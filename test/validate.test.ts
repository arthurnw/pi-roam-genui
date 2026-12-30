// Unit tests for OpenUI Lang validation, dev-native components, live Query checks, and patching.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildGuide, isMainConversation, PROMPT_SUMMARY } from "../src/openui/guide.ts";
import { languageFromPath } from "../src/openui/language.ts";
import { getComponentPropIndex } from "../src/openui/schema-props.ts";
import { findSecretInputs } from "../src/openui/secrets.ts";
import { patchCardSource, validateCardSource } from "../src/openui/validate.ts";
import { computeLiveToolNeeds } from "../src/web/live-tools.ts";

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
		assert.match(
			index,
			/Diff, Tests, Acceptance, Decision, GitChanges, Plan, CodeTour, Mermaid, LocalMedia, Choices, SessionCard, Tabs, Accordion, Stat, KeyValue, Json, Query/,
		);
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

	it("downgrades harmless optional-prop mismatches to warnings instead of rejecting", () => {
		const res = validateCardSource(`root = Col([Badge("ok", "invalidcolor"), Text("hi", "sm", "primary", "bold")])`);
		assert.equal(res.ok, true, res.ok ? "" : res.errors.join("\n"));
		if (res.ok) {
			assert.ok(res.warnings.length >= 1, "expected optional-prop warning");
		}
	});

	it("catches OpenUI semantic traps (+ [...], bare @Append/@Toggle, reactive $x = Query)", () => {
		const concatRes = validateCardSource(`root = Col([btn])
$items = ["a"]
btn = Button("Add", @Set($items, $items + ["b"]))`);
		assert.equal(concatRes.ok, false);
		if (!concatRes.ok) assert.match(concatRes.errors.join(" "), /Array concatenation/);

		const bareAppendRes = validateCardSource(`root = Col([btn])
$items = ["a"]
btn = Button("Add", @Append($items, "b"))`);
		assert.equal(bareAppendRes.ok, false);
		if (!bareAppendRes.ok) assert.match(bareAppendRes.errors.join(" "), /Bare `@Append/);

		const bareInActionRes = validateCardSource(`root = Col([btn])
$items = ["a"]
btn = Button("Toggle", Action([@Toggle($items, "a")]))`);
		assert.equal(bareInActionRes.ok, false);
		if (!bareInActionRes.ok) assert.match(bareInActionRes.errors.join(" "), /Bare `@Toggle/);

		const reactiveQueryRes = validateCardSource(`root = Col([Text($g.branch)])
$g = Query("git", {}, {branch: ""})`);
		assert.equal(reactiveQueryRes.ok, false);
		if (!reactiveQueryRes.ok) assert.match(reactiveQueryRes.errors.join(" "), /plain identifier/);

		// Quoted prose containing `+ [...]` must not false-positive.
		const quotedProseRes = validateCardSource(`root = Col([Text("Tip: avoid x + [y] syntax")])`);
		assert.equal(quotedProseRes.ok, true, quotedProseRes.ok ? "" : quotedProseRes.errors.join("\n"));
	});

	it("blocks password, API key, and token secret inputs while allowing benign fields", () => {
		assert.ok(findSecretInputs(`root = Col([Input($pw, "Pass", "password")])`).length > 0);
		assert.ok(findSecretInputs(`root = Col([Input($apiKey, "Key")])`).length > 0);
		assert.ok(findSecretInputs(`root = Col([Input($val, "GitHub Access Token")])`).length > 0);
		assert.ok(findSecretInputs(`root = Col([TextArea($x, "Notes", "Paste your secret key")])`).length > 0);

		const blocked = validateCardSource(`root = Col([Input($apiKey, "OpenAI API Key")])
$apiKey = ""`);
		assert.equal(blocked.ok, false);
		if (!blocked.ok) assert.match(blocked.errors.join(" "), /Blocked secret input/);

		// Benign fields including maxTokens must pass.
		const safe =
			validateCardSource(`root = Col([Input($maxTokens, "Max tokens", "number"), Input($branch, "Target branch")])
$maxTokens = 4096
$branch = "main"`);
		assert.equal(safe.ok, true, safe.ok ? "" : safe.errors.join("\n"));
	});

	it("gates main-conversation prompts and omits BASICS on repeat guide() calls", () => {
		assert.equal(isMainConversation({ known: true, main: "conv-main" }, "conv-main"), true);
		assert.equal(isMainConversation({ known: true, main: "conv-main" }, "conv-subagent"), false);
		assert.equal(isMainConversation({ known: false }, "conv-any"), true);
		assert.equal(isMainConversation(undefined, "conv-any"), true);

		const first = buildGuide(["lists", "stats", "dates", "text"], { includeBasics: true });
		assert.match(first, /### OpenUI Lang basics/);
		assert.match(first, /@Append\(list, item\)/);
		assert.match(first, /@Stats\(nums\)/);
		assert.match(first, /@FormatDate\(date/);
		assert.match(first, /@Capitalize\(str\)/);

		const repeat = buildGuide(["Mermaid"], { includeBasics: false });
		assert.doesNotMatch(repeat, /### OpenUI Lang basics/);
		assert.match(repeat, /Mermaid\(chart, title\?\)/);
	});

	it("validates all P1 components (LocalMedia, Choices, SessionCard, Tabs, Accordion, Stat, KeyValue, Json) and Query('terminal')", () => {
		const program = `root = Col([media, pick, sess, tabs, acc, stat, kv, js, termOut])
t = Query("terminal", {window: 1, tailLines: 20}, {ok: false, windows: [], activeWindow: null, output: ""}, 5)
media = LocalMedia("screenshots/demo.png", "Latest build")
pick = Choices("Deploy mode", [{id: "fast", label: "Fast", recommended: true}, "Canary"], false)
sess = SessionCard("01a2be86-fc0b-70dd-a0d1-ffa53fde71e0", "Worker thread", "Running tests", "busy")
tabs = Tabs([{label: "Summary", badge: "2", content: "All green"}, {label: "Raw", content: "ok"}])
acc = Accordion([{title: "Details", content: "Expanded info", open: true}])
stat = Stat("Bundle size", "1,056 KB", "-59%", "down", [2605, 1800, 1056])
kv = KeyValue([{key: "Branch", value: "main", mono: true, copyable: true}], "Env", 2)
js = Json({ok: true, count: 3}, "Payload")
termOut = Code(t.output, "text")`;

		const res = validateCardSource(program);
		assert.equal(res.ok, true, res.ok ? "" : res.errors.join("\n"));
		if (res.ok) {
			assert.deepEqual([...res.queries], ["terminal"]);
		}

		const p1Guide = buildGuide(
			["LocalMedia", "Choices", "SessionCard", "Tabs", "Accordion", "Stat", "KeyValue", "Json", "Query"],
			{
				includeBasics: false,
			},
		);
		assert.match(p1Guide, /LocalMedia\(path/);
		assert.match(p1Guide, /Choices\(title\?/);
		assert.match(p1Guide, /SessionCard\(sessionId/);
		assert.match(p1Guide, /Query\("terminal"/);
	});

	it("rejects external or unsafe LocalMedia paths at the worker validation boundary", () => {
		for (const badPath of [
			"https://example.com/pic.png",
			"http://localhost:8080/a.png",
			"javascript:alert(1)",
			"data:image/png;base64,AAAA",
			"//cdn.example.com/img.png",
		]) {
			const res = validateCardSource(`root = Col([LocalMedia(${JSON.stringify(badPath)})])`);
			assert.equal(res.ok, false, `expected LocalMedia(${badPath}) to be rejected`);
			if (!res.ok) {
				assert.match(res.errors.join(" "), /Unsafe LocalMedia path/);
			}
		}

		const okRes = validateCardSource(`root = Col([LocalMedia("screenshots/build.png", "Build")])`);
		assert.equal(okRes.ok, true, okRes.ok ? "" : okRes.errors.join("\n"));
	});

	it("derives positional prop indices from OPENUI_SCHEMA without hardcoded drift", () => {
		assert.equal(getComponentPropIndex("Input", "value"), 0);
		assert.equal(getComponentPropIndex("Input", "label"), 1);
		assert.equal(getComponentPropIndex("Input", "type"), 2);
		assert.equal(getComponentPropIndex("Input", "placeholder"), 3);
		assert.equal(getComponentPropIndex("TextArea", "label"), 1);
		assert.equal(getComponentPropIndex("TextArea", "placeholder"), 2);
		assert.equal(getComponentPropIndex("Select", "label"), 2);
		assert.equal(getComponentPropIndex("RadioGroup", "label"), 2);
		assert.equal(getComponentPropIndex("Slider", "label"), 4);
		assert.equal(getComponentPropIndex("SegmentedControl", "label"), 4);
		assert.equal(getComponentPropIndex("LocalMedia", "path"), 0);
		assert.equal(getComponentPropIndex("Button", "action"), 1);
	});

	it("computes live tool needs consistently for both rendered cards and alert pollers", () => {
		const sources = [
			`root = Col([Diff("src/a.ts"), LocalMedia("out.png")])`,
			`t = Query("terminal", {}, {output: ""})\nroot = Col([Code(t.output)])`,
		];
		assert.deepEqual(computeLiveToolNeeds(sources, { includeComponentReads: false }), {
			needVcs: false,
			needFiles: false,
			needSession: false,
			needTerminal: true,
		});
		assert.deepEqual(computeLiveToolNeeds(sources, { includeComponentReads: true }), {
			needVcs: true,
			needFiles: true,
			needSession: false,
			needTerminal: true,
		});
	});
});
