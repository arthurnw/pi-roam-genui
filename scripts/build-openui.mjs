// Builds two artifacts in src/generated/:
// 1. openui-web.js + openui-web.d.ts: Direct-DOM OpenUI runtime with Pi Roam CSP-safe style sheets
//    and Elanor code/math delegation, with React and @earendil-works/* kept external.
// 2. openui-schema.json + openui-schema.ts: Extended LibraryJSONSchema (OpenUI core minus unsafe
//    components + our dev-native & dashboard components and custom Pi Roam actions) for zero-React
//    worker/server validation.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "src", "generated");
mkdirSync(outDir, { recursive: true });

// 1. Build direct-DOM web bundle with CSP-safe <anw-genui-style> patches and externalized React.
const pageReactPlugin = {
	name: "page-react",
	setup({ onResolve, onLoad }) {
		const reactRe = /^react(-dom)?(\/.*)?$/;
		onResolve({ filter: reactRe }, ({ path: p, kind }) =>
			kind === "require-call" ? { path: p, namespace: "page-react" } : { path: p, external: true },
		);
		onLoad({ filter: /.*/, namespace: "page-react" }, ({ path: p }) => {
			const spec = JSON.stringify(p);
			const def = p.includes("jsx") ? "" : ` export { default } from ${spec};`;
			return { contents: `export * from ${spec};${def}` };
		});
	},
};

const externalHostPlugin = {
	name: "external-host",
	setup({ onResolve }) {
		onResolve({ filter: /^(@earendil-works\/|zod($|\/))/ }, ({ path: p }) => ({
			path: p,
			external: true,
		}));
	},
};

const curatedIconsPath = path.join(rootDir, "src", "openui", "curated-icons.ts");

const slimInterceptHits = {
	lucideDynamicImports: 0,
	intelligentUiCode: 0,
	reactComponentsCodeBlock: 0,
	intelligentUiMath: 0,
	reactComponentsMathRenderer: 0,
};

const slimOpenuiPlugin = {
	name: "slim-openui",
	setup({ onResolve, onLoad }) {
		// 1. Replace lucide-react/dynamicIconImports (~1,500 icons) with our curated ~115-icon map.
		onResolve({ filter: /lucideDynamicImports\.mjs$/ }, () => {
			slimInterceptHits.lucideDynamicImports++;
			return { path: curatedIconsPath };
		});

		// 2. Delegate OpenUI's Code & CodeBlock to Pi Roam's native Elanor CodeBlock (drops Prism/refractor/hljs).
		onLoad({ filter: /@openuidev\/intelligent-ui-library\/dist\/components\/Code\/Code\.mjs$/ }, () => {
			slimInterceptHits.intelligentUiCode++;
			return {
				contents: `import { createElement } from "react";
import { CodeBlock } from "@earendil-works/elanor-markdown/react";
export function Code({ code, language }) {
	return createElement(CodeBlock, { code: code ?? "", language: language || undefined });
}
`,
				loader: "js",
			};
		});

		onLoad({ filter: /@openuidev\/react-components\/dist\/components\/CodeBlock\/CodeBlock\.mjs$/ }, () => {
			slimInterceptHits.reactComponentsCodeBlock++;
			return {
				contents: `import { createElement } from "react";
import { CodeBlock as ElanorCodeBlock } from "@earendil-works/elanor-markdown/react";
export function CodeBlock({ language, codeString }) {
	return createElement(ElanorCodeBlock, { code: codeString ?? "", language: language || undefined });
}
`,
				loader: "js",
			};
		});

		// 3. Delegate OpenUI's Math to Pi Roam's native Elanor Formula (drops both copies of KaTeX).
		onLoad({ filter: /@openuidev\/intelligent-ui-library\/dist\/components\/Math\/Math\.mjs$/ }, () => {
			slimInterceptHits.intelligentUiMath++;
			return {
				contents: `import { createElement } from "react";
import { Formula } from "@earendil-works/elanor-markdown/react";
export function MathBlock({ tex, inline }) {
	return createElement(Formula, { tex: tex ?? "", layout: inline ? "inline" : "block" });
}
`,
				loader: "js",
			};
		});

		onLoad(
			{ filter: /@openuidev\/react-components\/dist\/components\/TextContentWrapper\/mathRenderer\.mjs$/ },
			() => {
				slimInterceptHits.reactComponentsMathRenderer++;
				return {
					contents: `export default function noopMathRenderer() { return (tree) => tree; }\n`,
					loader: "js",
				};
			},
		);
	},
};

const PATCHES = [[/createElement\(["']style["']\)/g, 'createElement("anw-genui-style")']];

const cspPatchPlugin = {
	name: "csp-patch-openui",
	setup({ onResolve, onLoad }) {
		onResolve({ filter: /katex\/dist\/katex\.min\.css$/ }, () => ({
			path: "katex-css-stub",
			namespace: "katex-stub",
		}));
		onLoad({ filter: /.*/, namespace: "katex-stub" }, () => ({
			contents: "export default {};",
			loader: "js",
		}));
		onLoad({ filter: /node_modules\/.*\.(mjs|js|cjs)$/ }, ({ path: filePath }) => {
			let contents = readFileSync(filePath, "utf8");
			let modified = false;
			for (const [pattern, replacement] of PATCHES) {
				if (pattern.test(contents)) {
					contents = contents.replace(pattern, replacement);
					modified = true;
				}
			}
			return modified ? { contents, loader: "js" } : null;
		});
	},
};

await build({
	entryPoints: [path.join(rootDir, "src", "openui", "web-entry.ts")],
	outfile: path.join(outDir, "openui-web.js"),
	bundle: true,
	format: "esm",
	platform: "browser",
	target: ["es2022"],
	minify: true,
	legalComments: "none",
	define: {
		"process.env.NODE_ENV": '"production"',
		"import.meta.env.MODE": '"production"',
		"import.meta.env": '{"MODE":"production"}',
		"import.meta.url": '""',
		__dirname: '""',
		__filename: '""',
	},
	plugins: [pageReactPlugin, externalHostPlugin, slimOpenuiPlugin, cspPatchPlugin],
});

const missedIntercepts = Object.entries(slimInterceptHits)
	.filter(([, count]) => count === 0)
	.map(([name]) => name);
if (missedIntercepts.length > 0) {
	throw new Error(
		`slimOpenuiPlugin failed: expected intercepts fired 0 times (${missedIntercepts.join(", ")}). Upstream OpenUI package paths may have changed.`,
	);
}

writeFileSync(
	path.join(outDir, "openui-web.d.ts"),
	`import type * as IntelligentUI from "@openuidev/intelligent-ui-library";
import type * as ReactLang from "@openuidev/react-lang";

export declare const baseOpenuiLibrary: typeof IntelligentUI.library;
export declare const ThemeProvider: typeof IntelligentUI.ThemeProvider;
export type ThemeProviderProps = IntelligentUI.ThemeProviderProps;

export declare const BuiltinActionType: typeof ReactLang.BuiltinActionType;
export declare const createParser: typeof ReactLang.createParser;
export declare const defineAction: typeof ReactLang.defineAction;
export declare const defineComponent: typeof ReactLang.defineComponent;
export declare const mergeStatements: typeof ReactLang.mergeStatements;
export declare const Renderer: typeof ReactLang.Renderer;
export declare const useRendererQuery: typeof ReactLang.useRendererQuery;

export type ActionEvent = ReactLang.ActionEvent;
export type ComponentRenderProps<P = Record<string, unknown>> = ReactLang.ComponentRenderProps<P>;
export type OpenUIError = ReactLang.OpenUIError;
export type ParseResult = ReactLang.ParseResult;
`,
);

// 2. Generate combined LibraryJSONSchema for worker/server validation without React.
const { library } = await import("@openuidev/intelligent-ui-library");
const { defineComponent, defineAction } = await import("@openuidev/lang-core");
const specs = await import(path.join(rootDir, "src", "openui", "dev-specs.ts"));

const noop = () => null;

const extended = library.extend({
	components: {
		remove: [...specs.REMOVED_OPENUI_COMPONENTS],
		add: specs.DEV_COMPONENT_SPECS.map((spec) =>
			defineComponent({
				name: spec.name,
				props: spec.props,
				description: spec.description,
				component: noop,
			}),
		),
	},
	actions: {
		add: specs.GENUI_ACTION_SPECS.map((spec) =>
			defineAction({
				name: spec.name,
				params: spec.params,
				description: spec.description,
			}),
		),
	},
});

const schema = extended.toJSONSchema();
writeFileSync(path.join(outDir, "openui-schema.json"), `${JSON.stringify(schema, null, "\t")}\n`);
writeFileSync(
	path.join(outDir, "openui-schema.ts"),
	`// Auto-generated by scripts/build-openui.mjs — do not edit by hand.\nimport type { LibraryJSONSchema } from "@openuidev/lang-core";\n\nexport const OPENUI_SCHEMA = ${JSON.stringify(schema)} as unknown as LibraryJSONSchema;\n`,
);

console.log(
	`Built openui-web.js and openui-schema.json (${Object.keys(extended.components).length} components, ${Object.keys(extended.actions ?? {}).length} custom actions; slim intercepts: ${Object.entries(
		slimInterceptHits,
	)
		.map(([k, v]) => `${k}=${v}`)
		.join(", ")}).`,
);
