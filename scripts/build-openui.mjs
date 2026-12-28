// Builds two artifacts in src/generated/:
// 1. openui-web.js + openui-web.d.ts: Direct-DOM OpenUI runtime with Pi Roam CSP-safe style sheets
//    and MathML math output, with React and @earendil-works/* kept external.
// 2. openui-schema.json: Extended LibraryJSONSchema (OpenUI core minus unsafe components + our
//    7 dev-native components and 3 custom Pi Roam actions) for zero-React worker/server validation.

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

const PATCHES = [
	[/createElement\(["']style["']\)/g, 'createElement("anw-genui-style")'],
	[/output:\s*["']htmlAndMathml["']/g, 'output: "mathml"'],
	[/import\(["']katex\/dist\/katex\.min\.css["']\)\.catch\(\(\)\s*=>\s*void 0\)/g, "Promise.resolve(void 0)"],
	[/import\(["']katex\/dist\/katex\.min\.css["']\)/g, "Promise.resolve(void 0)"],
];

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
			// Force rehype-katex to MathML-only output too.
			if (/mathRenderer\.mjs$/.test(filePath) && contents.includes("rehype_katex_default as default")) {
				contents = contents.replace(
					"export {\n  rehype_katex_default as default\n};",
					'export default (options) => rehype_katex_default({ ...options, output: "mathml" });',
				);
				modified = true;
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
	plugins: [pageReactPlugin, externalHostPlugin, cspPatchPlugin],
});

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
		add: [
			defineComponent({
				name: "Diff",
				props: specs.DiffPropsSchema,
				description: "Unified code diff with syntax tinting and click-to-open in Pi Files/Changes.",
				component: noop,
			}),
			defineComponent({
				name: "Tests",
				props: specs.TestsPropsSchema,
				description: "Test run summary with pass/fail filters, failure messages, and clickable file:line links.",
				component: noop,
			}),
			defineComponent({
				name: "Acceptance",
				props: specs.AcceptancePropsSchema,
				description: "Proof-of-done acceptance criteria list with statuses, notes, and clickable evidence links.",
				component: noop,
			}),
			defineComponent({
				name: "Decision",
				props: specs.DecisionPropsSchema,
				description: "Interactive weighted criteria comparison matrix with live weight sliders and ranking.",
				component: noop,
			}),
			defineComponent({
				name: "GitChanges",
				props: specs.GitChangesPropsSchema,
				description: "Changed git files list with status badges, +/- line counts, and click-to-open diffs.",
				component: noop,
			}),
			defineComponent({
				name: "Plan",
				props: specs.PlanPropsSchema,
				description: "Interactive engineering plan with step statuses, risk badges, and clickable file links.",
				component: noop,
			}),
			defineComponent({
				name: "CodeTour",
				props: specs.CodeTourPropsSchema,
				description: "Guided multi-file code walkthrough with highlighted lines and click-to-open at line.",
				component: noop,
			}),
		],
	},
	actions: {
		add: [
			defineAction({
				name: "OpenFile",
				params: specs.OpenFileActionSchema,
				description: "Open a workspace file in Pi Roam's File pane at an optional 1-based line.",
			}),
			defineAction({
				name: "OpenChanges",
				params: specs.OpenChangesActionSchema,
				description: "Open Pi Roam's Changes pane for the current repository.",
			}),
			defineAction({
				name: "Copy",
				params: specs.CopyActionSchema,
				description: "Copy text to the user's clipboard.",
			}),
		],
	},
});

const schema = extended.toJSONSchema();
writeFileSync(path.join(outDir, "openui-schema.json"), `${JSON.stringify(schema, null, "\t")}\n`);
writeFileSync(
	path.join(outDir, "openui-schema.ts"),
	`// Auto-generated by scripts/build-openui.mjs — do not edit by hand.\nimport type { LibraryJSONSchema } from "@openuidev/lang-core";\n\nexport const OPENUI_SCHEMA = ${JSON.stringify(schema)} as unknown as LibraryJSONSchema;\n`,
);

console.log(
	`Built openui-web.js and openui-schema.json (${Object.keys(extended.components).length} components, ${Object.keys(extended.actions ?? {}).length} custom actions).`,
);
