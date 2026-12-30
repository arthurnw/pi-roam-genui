// Unit tests for OpenUI Lang validation, dev-native components, live Query checks, and patching.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildGuide, PROMPT_SUMMARY } from "../src/openui/guide.ts";
import { languageFromPath } from "../src/openui/language.ts";
import { patchCardSource, validateCardSource } from "../src/openui/validate.ts";

describe("validateCardSource", () => {
	it("accepts all 8 dev-native components (including Mermaid) and custom Pi Roam actions", () => {
		const program = `root = Col([d, t, a, dec, g, p, ct, m, btn])
d = Diff("src/app.ts", "@@ -1 +1 @@\\n-old\\n+new")
t = Tests("Unit", [{name: "renders", status: "pass", file: "test/app.test.ts", line: 12}])
a = Acceptance("Ship check", [{label: "Zero warnings", status: "pass", file: "src/app.ts", line: 1}])
dec = Decision("Database", [{key: "speed", label: "Speed", weight: 8}], [{id: "sqlite", label: "SQLite", scores: {speed: 9}}])
g = GitChanges("Branch", "main", "origin/main", [{path: "src/app.ts", status: "modified", added: 10, removed: 2}])
p = Plan("Rollout", [{id: "1", title: "Ship plugin", status: "active", files: ["server.ts"], risk: "low"}], true)
ct = CodeTour("Auth flow", [{title: "Entry", file: "src/auth.ts", startLine: 1, endLine: 10, note: "Checks token"}])
m = Mermaid("flowchart TD\\n  A[Plugins] --> B[Registry]", "Architecture")
btn = Button("Open file", @OpenFile("src/app.ts", 42))`;

		const res = validateCardSource(program);
		assert.equal(res.ok, true, res.ok ? "" : res.errors.join("\n"));

		const minimalMermaid = `root = Col([Mermaid("sequenceDiagram\\n  A->>B: ping")])`;
		const minRes = validateCardSource(minimalMermaid);
		assert.equal(minRes.ok, true, minRes.ok ? "" : minRes.errors.join("\n"));
	});

	it("accepts supported live Query() calls and rejects unknown query tools", () => {
		const valid = `root = Col([changes, sessTitle])
g = Query("git", {scope: "uncommitted"}, {branch: "", base: "", files: [], commits: []}, 10)
s = Query("session", {}, {model: "", mainStatus: "idle"}, 5)
changes = GitChanges("Live Git", g.branch, g.base, g.files, g.commits)
sessTitle = Caption("Model: " + s.model)`;

		const okRes = validateCardSource(valid);
		assert.equal(okRes.ok, true, okRes.ok ? "" : okRes.errors.join("\n"));
		if (okRes.ok) {
			assert.deepEqual([...okRes.queries].sort(), ["git", "session"]);
		}

		const badQuery = `root = Col([Title(x.out)])
x = Query("bash", {cmd: "rm -rf /"}, {out: ""})`;
		const badRes = validateCardSource(badQuery);
		assert.equal(badRes.ok, false);
		if (!badRes.ok) {
			assert.match(badRes.errors.join(" "), /Unsupported Query\("bash"/);
		}
	});

	it("rejects removed unsafe HtmlView component", () => {
		const unsafe = `root = Col([h])
h = HtmlView("<script>alert(1)</script>")`;
		const res = validateCardSource(unsafe);
		assert.equal(res.ok, false);
	});

	it("merges partial statement patches via patchCardSource", () => {
		const base = `root = Col([heading, body])
heading = Title("Before", "lg")
body = Text("Details")`;
		const merged = patchCardSource(base, `heading = Title("After", "lg")`);
		assert.match(merged, /After/);
		assert.match(merged, /Details/);
		assert.equal(validateCardSource(merged).ok, true);
	});

	it("builds on-demand guide for requested parts including Mermaid and density rules", () => {
		const index = buildGuide();
		assert.match(index, /Diff, Tests, Acceptance, Decision, GitChanges, Plan, CodeTour, Mermaid, Query/);
		assert.match(index, /4px steps/);
		assert.match(index, /Mermaid\(chart, title\?\)/);
		const detail = buildGuide(["Decision", "Mermaid", "Query"]);
		assert.match(detail, /Decision\(title\?/);
		assert.match(detail, /Mermaid\(chart, title\?\)/);
		assert.match(detail, /Query\("git"/);
		assert.match(PROMPT_SUMMARY, /Mermaid\(chart, title\?\)/);
		assert.match(PROMPT_SUMMARY, /NEVER fake flowcharts/);
	});

	it("infers Shiki languages from file paths", () => {
		assert.equal(languageFromPath("src/app.tsx"), "tsx");
		assert.equal(languageFromPath("scripts/build.mjs"), "js");
		assert.equal(languageFromPath("Dockerfile"), "dockerfile");
		assert.equal(languageFromPath("README"), undefined);
	});
});
