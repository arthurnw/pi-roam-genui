// Pure file-extension to Shiki language-id mapper (Node- and browser-safe).

const EXT_TO_LANG: Record<string, string> = {
	ts: "ts",
	mts: "ts",
	cts: "ts",
	tsx: "tsx",
	js: "js",
	mjs: "js",
	cjs: "js",
	jsx: "jsx",
	json: "json",
	jsonc: "jsonc",
	css: "css",
	scss: "scss",
	html: "html",
	htm: "html",
	xml: "xml",
	svg: "xml",
	md: "markdown",
	mdx: "mdx",
	py: "python",
	rb: "ruby",
	rs: "rust",
	go: "go",
	java: "java",
	kt: "kotlin",
	swift: "swift",
	c: "c",
	h: "c",
	cc: "cpp",
	cpp: "cpp",
	hpp: "cpp",
	cs: "csharp",
	php: "php",
	sh: "bash",
	bash: "bash",
	zsh: "bash",
	sql: "sql",
	yml: "yaml",
	yaml: "yaml",
	toml: "toml",
	dockerfile: "dockerfile",
	graphql: "graphql",
	gql: "graphql",
	lua: "lua",
	zig: "zig",
};

/** Infer a Shiki language id from a file path or basename. */
export function languageFromPath(filePath: string): string | undefined {
	const base = filePath.split("/").pop()?.toLowerCase() ?? "";
	if (base === "dockerfile" || base.startsWith("dockerfile.")) return "dockerfile";
	if (base === "makefile") return "makefile";
	const dot = base.lastIndexOf(".");
	if (dot <= 0) return undefined;
	return EXT_TO_LANG[base.slice(dot + 1)];
}
