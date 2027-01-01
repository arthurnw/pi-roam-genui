// Real-Chromium component render & interaction tests via Pi Roam's componentPage harness.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AcceptanceView } from "../src/components/acceptance-view.tsx";
import { AccordionView } from "../src/components/accordion-view.tsx";
import { ChoicesView } from "../src/components/choices-view.tsx";
import { CodeTourView } from "../src/components/code-tour-view.tsx";
import { DecisionView } from "../src/components/decision-view.tsx";
import { DiffView } from "../src/components/diff-view.tsx";
import { GitChangesView } from "../src/components/git-changes-view.tsx";
import { JsonView } from "../src/components/json-view.tsx";
import { KeyValueView } from "../src/components/key-value-view.tsx";
import { inferLocalMediaKind, isSafeLocalMediaPath, LocalMediaView } from "../src/components/local-media-view.tsx";
import { type GenuiMermaidApi, MermaidView } from "../src/components/mermaid-view.tsx";
import { PlanView } from "../src/components/plan-view.tsx";
import { SessionCardView } from "../src/components/session-card-view.tsx";
import { buildSparklinePoints, StatView } from "../src/components/stat-view.tsx";
import { TabsView } from "../src/components/tabs-view.tsx";
import { TestsView } from "../src/components/tests-view.tsx";
import { GenuiHostContext, type GenuiHostContextValue } from "../src/web/host-context.tsx";
import { stripAnsi } from "../src/web/terminal-tool.ts";

function makeMockHost(overrides: Partial<GenuiHostContextValue> = {}) {
	const calls = {
		openedFiles: [] as { path: string; line?: number }[],
		openedChanges: 0,
		mergedStates: [] as Record<string, unknown>[],
		sentMessages: [] as string[],
		submittedSummaries: [] as string[],
	};
	const host: GenuiHostContextValue = {
		session: "test-session" as SessionId,
		conversation: "main" as ConversationKey,
		cardId: "test-card",
		cardState: {},
		mergeCardState: (patch) => {
			calls.mergedStates.push(patch);
		},
		openFile: (path, line) => {
			calls.openedFiles.push({ path, line });
		},
		openChanges: () => {
			calls.openedChanges++;
		},
		readFileText: async () => "line 1\nline 2\nline 3\nline 4",
		readVcsPatch: async () => "@@ -1,2 +1,2 @@\n-old\n+new",
		sendToAgent: async (text) => {
			calls.sentMessages.push(text);
		},
		markSubmitted: (summary) => {
			calls.submittedSummaries.push(summary);
		},
		copyText: async () => true,
		...overrides,
	};
	return { host, calls };
}

describe("anw.genui dev components (browser)", () => {
	it("renders Diff, Tests, Acceptance, GitChanges, Plan, CodeTour, and handles interactions", async () => {
		const page = await componentPage();
		const { host, calls } = makeMockHost();

		page.render(
			<GenuiHostContext.Provider value={host}>
				<div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
					<DiffView
						path="src/app.ts"
						patch={"@@ -1,2 +1,2 @@\n-const a = 1;\n+const a = 2;"}
						title="Sample Diff"
					/>
					<TestsView
						cases={[
							{ name: "passes cleanly", status: "pass", file: "test/a.test.ts", line: 10 },
							{
								name: "fails with message",
								status: "fail",
								file: "test/b.test.ts",
								line: 22,
								message: "expected 2 to equal 1",
							},
						]}
						title="Suite"
					/>
					<AcceptanceView
						criteria={[{ label: "Zero warnings", status: "pass", file: "src/app.ts", line: 1 }]}
						title="Checklist"
					/>
					<GitChangesView
						base="origin/main"
						branch="feat/test"
						files={[{ path: "src/index.ts", status: "modified", added: 5, removed: 2 }]}
						title="Branch Changes"
					/>
					<PlanView
						interactive
						steps={[
							{ id: "s1", title: "Step One", status: "pending", files: ["src/plan.ts"] },
							{ id: "s2", title: "Step Two", status: "done" },
						]}
						title="Build Plan"
					/>
					<CodeTourView
						steps={[
							{
								title: "First stop",
								file: "src/one.ts",
								startLine: 1,
								endLine: 2,
								note: "Intro note",
								code: "const x = 1;",
							},
							{
								title: "Second stop",
								file: "src/two.ts",
								startLine: 3,
								endLine: 4,
								note: "Detail note",
								code: "const y = 2;",
							},
						]}
						title="Tour"
					/>
				</div>
			</GenuiHostContext.Provider>,
		);

		// Verify all 6 views rendered (React 19 commits asynchronously)
		assert.ok(await page.screen.findByText("Sample Diff"));
		assert.ok(page.screen.getByText("expected 2 to equal 1"));
		assert.ok(page.screen.getByText("Zero warnings"));
		assert.ok(page.screen.getByText("feat/test → origin/main"));
		assert.ok(page.screen.getByText("1 / 2 done (50%)"));
		assert.ok(page.screen.getByText("Intro note"));

		// Filter Tests to passed only -> failure message disappears
		await page.user.click(page.screen.getByText("pass (1)"));
		assert.equal(page.screen.queryByText("expected 2 to equal 1"), null);

		// Click file link chip in Acceptance -> invokes openFile
		await page.user.click(page.screen.getByText("src/app.ts:1"));
		assert.deepEqual(calls.openedFiles[0], { path: "src/app.ts", line: 1 });

		// Click Changes button in Diff -> invokes openChanges
		const changesBtns = page.screen.getAllByText("Changes");
		await page.user.click(changesBtns[0]!);
		assert.equal(calls.openedChanges, 1);

		// Toggle Step One in Plan -> persists status "active"
		const planToggles = page.screen.getAllByTitle("Click to cycle status");
		await page.user.click(planToggles[0]!);
		assert.deepEqual(calls.mergedStates.at(-1), { "__plan_Build Plan": { s1: "active" } });

		// Advance CodeTour to Step 2 -> shows Detail note & persists index 1
		await page.user.click(page.screen.getByText("Next"));
		assert.ok(await page.screen.findByText("Detail note"));
		assert.deepEqual(calls.mergedStates.at(-1), { __tour_Tour: 1 });

		assert.equal(page.errors.length, 0);
	});

	it("renders DecisionView, sends choice, and marks card submitted", async () => {
		const page = await componentPage();
		const { host, calls } = makeMockHost();

		page.render(
			<GenuiHostContext.Provider value={host}>
				<DecisionView
					criteria={[
						{ key: "speed", label: "Speed", weight: 8 },
						{ key: "safety", label: "Safety", weight: 7 },
					]}
					options={[
						{ id: "opt-a", label: "Option A", scores: { speed: 9, safety: 8 }, recommended: true },
						{ id: "opt-b", label: "Option B", scores: { speed: 6, safety: 9 } },
					]}
					submitLabel="Select"
					title="Pick Architecture"
				/>
			</GenuiHostContext.Provider>,
		);

		assert.ok(await page.screen.findByText("Pick Architecture"));
		await page.user.click(page.screen.getByText("Select Option A"));
		assert.equal(calls.sentMessages.length, 1);
		assert.match(calls.sentMessages[0]!, /Option A/);
		assert.equal(calls.submittedSummaries.length, 1);
		assert.match(calls.submittedSummaries[0]!, /Option A/);
		assert.equal(page.errors.length, 0);
	});

	it("renders MermaidView with SVG output, zoom controls, copy source, and syntax error fallback", async () => {
		const page = await componentPage();
		const copied: string[] = [];
		const { host } = makeMockHost({
			copyText: async (text) => {
				copied.push(text);
				return true;
			},
		});

		const mockMermaid: GenuiMermaidApi = {
			initialize: () => {},
			render: async (_id, text) => {
				if (text.includes("BROKEN")) {
					throw new Error("Parse error on line 1");
				}
				return {
					svg: `<svg data-testid="rendered-mmd" viewBox="0 0 120 40"><rect class="basic label-container" width="100" height="30"/><text>Flow OK</text></svg>`,
				};
			},
		};
		const loadMermaid = async () => mockMermaid;

		page.render(
			<GenuiHostContext.Provider value={host}>
				<div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
					<MermaidView
						chart={"flowchart TD\n  A[Plugins] --> B[Registry]"}
						loadMermaid={loadMermaid}
						title="Registry Flow"
					/>
					<MermaidView chart="BROKEN SYNTAX" loadMermaid={loadMermaid} title="Broken Diagram" />
				</div>
			</GenuiHostContext.Provider>,
		);

		assert.ok(await page.screen.findByText("Registry Flow"));
		assert.ok(await page.screen.findByText("Flow OK"));
		assert.ok(await page.screen.findByText(/Mermaid diagram error: Parse error on line 1/));

		// Zoom in -> 125%, then reset -> 100%
		await page.user.click(page.screen.getByLabelText("Zoom in"));
		assert.ok(await page.screen.findByText("125%"));
		await page.user.click(page.screen.getByLabelText("Reset zoom"));
		assert.ok(await page.screen.findByText("100%"));

		// Copy Mermaid source
		const copyBtns = page.screen.getAllByLabelText("Copy Mermaid source");
		await page.user.click(copyBtns[0]!);
		assert.equal(copied[0], "flowchart TD\n  A[Plugins] --> B[Registry]");

		assert.equal(page.errors.length, 0);
	});

	it("retries MermaidView after a transient loader failure", async () => {
		const page = await componentPage();
		const { host } = makeMockHost();
		let attempts = 0;

		const loadMermaid = async (): Promise<GenuiMermaidApi> => {
			attempts += 1;
			if (attempts === 1) throw new Error("Failed to load Mermaid script");
			return {
				initialize: () => {},
				render: async () => ({
					svg: `<svg viewBox="0 0 80 30"><text>Recovered OK</text></svg>`,
				}),
			};
		};

		page.render(
			<GenuiHostContext.Provider value={host}>
				<MermaidView chart={"flowchart TD\n  A --> B"} loadMermaid={loadMermaid} title="Retry Flow" />
			</GenuiHostContext.Provider>,
		);

		assert.ok(await page.screen.findByText(/Mermaid diagram error: Failed to load Mermaid script/));
		await page.user.click(page.screen.getByLabelText("Retry Mermaid render"));
		assert.ok(await page.screen.findByText("Recovered OK"));
		assert.equal(attempts, 2);
		assert.equal(page.errors.length, 0);
	});

	it("renders P1 components (Choices, LocalMedia, SessionCard, Tabs, Accordion, Stat, KeyValue, Json)", async () => {
		const page = await componentPage();
		const drafts: string[] = [];
		const openedSessions: string[] = [];
		const copied: string[] = [];
		const { host, calls } = makeMockHost({
			addToDraft: (text) => {
				drafts.push(text);
				return true;
			},
			openSession: (id) => {
				openedSessions.push(id);
			},
			readFileDownloadUrl: async () => "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
			copyText: async (text) => {
				copied.push(text);
				return true;
			},
		});

		// Verify pure helpers
		assert.equal(isSafeLocalMediaPath("uploads/shot.png"), true);
		assert.equal(isSafeLocalMediaPath("https://evil.example/a.png"), false);
		assert.equal(inferLocalMediaKind("demo.mp4"), "video");
		assert.equal(inferLocalMediaKind("shot.webp"), "image");
		assert.equal(stripAnsi("\u001b[32mPASS\u001b[0m tests\r\n"), "PASS tests\n");
		assert.ok(buildSparklinePoints([10, 20, 15]).split(" ").length === 3);

		page.render(
			<GenuiHostContext.Provider value={host}>
				<div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
					<ChoicesView
						multi
						options={[
							{ id: "a", label: "Run lint", recommended: true },
							{ id: "b", label: "Run tests", description: "Unit + Chromium" },
						]}
						title="Next checks"
					/>
					<LocalMediaView caption="Build screenshot" path="uploads/demo.png" />
					<LocalMediaView path="https://evil.example/bad.png" />
					<SessionCardView
						folder="/Users/anw/code/demo"
						model="claude-sonnet"
						note="Running P1 verification"
						sessionId="sess-123"
						status="busy"
						title="Sibling Worker"
					/>
					<TabsView
						items={[
							{ id: "t1", label: "Overview", badge: "1", content: "Overview content" },
							{ id: "t2", label: "Logs", content: "Logs content" },
						]}
						title="Report"
					/>
					<AccordionView
						items={[
							{ id: "a1", title: "Section One", content: "Hidden body", open: false },
							{ id: "a2", title: "Section Two", content: "Visible body", open: true },
						]}
					/>
					<StatView
						delta="-59%"
						label="Bundle size"
						sparkline={[2605, 1600, 1056]}
						trend="down"
						value="1,056 KB"
					/>
					<KeyValueView
						columns={2}
						items={[{ key: "Branch", value: "main", mono: true, copyable: true }]}
						title="Metadata"
					/>
					<JsonView data={{ ok: true, nested: { count: 4 } }} title="Payload" />
				</div>
			</GenuiHostContext.Provider>,
		);

		assert.ok(await page.screen.findByText("Next checks"));
		assert.ok(await page.screen.findByText("Build screenshot"));
		assert.ok(await page.screen.findByText(/LocalMedia only accepts workspace or uploads file paths/));
		assert.ok(await page.screen.findByText("Sibling Worker"));
		assert.ok(await page.screen.findByText("Overview content"));
		assert.ok(await page.screen.findByText("Visible body"));
		assert.ok(await page.screen.findByText("1,056 KB"));
		assert.ok(await page.screen.findByText("Metadata"));

		// Choices multi-select: pick both, test Add to draft and Send
		await page.user.click(page.screen.getByText("Run lint"));
		await page.user.click(page.screen.getByText("Run tests"));
		await page.user.click(page.screen.getByText("Add to draft"));
		assert.equal(drafts[0], "Next checks: Run lint, Run tests");
		await page.user.click(page.screen.getByText("Send (2)"));
		assert.equal(calls.sentMessages[0], "Next checks: Run lint, Run tests");

		// LocalMedia lightbox open & close
		await page.user.click(page.screen.getByLabelText("Open image lightbox"));
		assert.ok(await page.screen.findByRole("dialog"));
		await page.user.click(page.screen.getByLabelText("Close preview"));
		assert.equal(page.screen.queryByRole("dialog"), null);

		// SessionCard Open navigation
		await page.user.click(page.screen.getByText("Open"));
		assert.deepEqual(openedSessions, ["sess-123"]);

		// Tabs switch
		await page.user.click(page.screen.getByText("Logs"));
		assert.ok(await page.screen.findByText("Logs content"));

		// Accordion toggle
		await page.user.click(page.screen.getByText("Section One"));
		assert.ok(await page.screen.findByText("Hidden body"));

		// KeyValue copy & Json copy
		await page.user.click(page.screen.getByLabelText("Copy Branch"));
		await page.user.click(page.screen.getByLabelText("Copy JSON"));
		assert.equal(copied[0], "main");
		assert.match(copied[1]!, /"count": 4/);

		assert.equal(page.errors.length, 0);
	});
});
