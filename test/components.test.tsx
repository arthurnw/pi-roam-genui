// Real-Chromium component render & interaction tests via Pi Roam's componentPage harness.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AcceptanceView } from "../src/components/acceptance-view.tsx";
import { CodeTourView } from "../src/components/code-tour-view.tsx";
import { DecisionView } from "../src/components/decision-view.tsx";
import { DiffView } from "../src/components/diff-view.tsx";
import { GitChangesView } from "../src/components/git-changes-view.tsx";
import { type GenuiMermaidApi, MermaidView } from "../src/components/mermaid-view.tsx";
import { PlanView } from "../src/components/plan-view.tsx";
import { TestsView } from "../src/components/tests-view.tsx";
import { GenuiHostContext, type GenuiHostContextValue } from "../src/web/host-context.tsx";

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
});
