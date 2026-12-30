// Shared OpenUI component & action specifications for anw.genui's dev-native catalog.
// Imported by both the OpenUI build/schema generator (Node) and the web React component registry.

import { z } from "zod/v4";

/** Base OpenUI components removed for safety/CSP in direct-DOM mode (arbitrary HTML belongs in pi.html-widgets). */
export const REMOVED_OPENUI_COMPONENTS = ["HtmlView", "Image", "YouTube"] as const;

/** Allowed live host data query names for OpenUI `Query(toolName, args, defaults, refreshInterval?)`. */
export const LIVE_QUERY_TOOLS = ["git", "file", "session"] as const;
export type LiveQueryTool = (typeof LIVE_QUERY_TOOLS)[number];

/** Dev-native component prop schemas — single source of truth for validation, prompt docs, and React props. */
export const DiffPropsSchema = z.object({
	path: z.string(),
	patch: z.string().optional(),
	oldText: z.string().optional(),
	newText: z.string().optional(),
	title: z.string().optional(),
});

export const TestCaseSchema = z.object({
	name: z.string(),
	status: z.enum(["pass", "fail", "skip"]),
	durationMs: z.number().optional(),
	file: z.string().optional(),
	line: z.number().optional(),
	message: z.string().optional(),
	suite: z.string().optional(),
});

export const TestsPropsSchema = z.object({
	title: z.string().optional(),
	cases: z.array(TestCaseSchema),
	summary: z.string().optional(),
});

export const AcceptanceItemSchema = z.object({
	label: z.string(),
	status: z.enum(["pass", "fail", "pending", "blocked"]),
	note: z.string().optional(),
	file: z.string().optional(),
	line: z.number().optional(),
	evidence: z.string().optional(),
});

export const AcceptancePropsSchema = z.object({
	title: z.string().optional(),
	criteria: z.array(AcceptanceItemSchema),
});

export const DecisionCriterionSchema = z.object({
	key: z.string(),
	label: z.string(),
	weight: z.number().optional(),
});

export const DecisionOptionSchema = z.object({
	id: z.string(),
	label: z.string(),
	summary: z.string().optional(),
	scores: z.record(z.string(), z.number()),
	pros: z.array(z.string()).optional(),
	cons: z.array(z.string()).optional(),
	recommended: z.boolean().optional(),
});

export const DecisionPropsSchema = z.object({
	title: z.string().optional(),
	criteria: z.array(DecisionCriterionSchema),
	options: z.array(DecisionOptionSchema),
	submitLabel: z.string().optional(),
});

export const GitFileSchema = z.object({
	path: z.string(),
	status: z.enum(["added", "modified", "deleted", "renamed", "copied", "typechange"]),
	added: z.number().optional(),
	removed: z.number().optional(),
	previous: z.string().optional(),
});

export const GitChangesPropsSchema = z.object({
	title: z.string().optional(),
	branch: z.string().optional(),
	base: z.string().optional(),
	files: z.array(GitFileSchema).optional(),
	commits: z
		.array(
			z.object({
				id: z.string(),
				summary: z.string(),
				author: z.string().optional(),
			}),
		)
		.optional(),
});

export const PlanStepSchema = z.object({
	id: z.string(),
	title: z.string(),
	status: z.enum(["done", "active", "pending", "blocked", "skipped"]),
	note: z.string().optional(),
	files: z.array(z.string()).optional(),
	risk: z.enum(["low", "medium", "high"]).optional(),
});

export const PlanPropsSchema = z.object({
	title: z.string().optional(),
	steps: z.array(PlanStepSchema),
	interactive: z.boolean().optional(),
});

export const CodeTourStepSchema = z.object({
	title: z.string(),
	file: z.string(),
	startLine: z.number().optional(),
	endLine: z.number().optional(),
	note: z.string(),
	code: z.string().optional(),
});

export const CodeTourPropsSchema = z.object({
	title: z.string().optional(),
	steps: z.array(CodeTourStepSchema),
});

export const MermaidPropsSchema = z.object({
	chart: z.string(),
	title: z.string().optional(),
});

/** Custom Pi Roam actions available inside OpenUI Lang cards. */
export const OpenFileActionSchema = z.object({
	path: z.string(),
	line: z.number().optional(),
});

export const OpenChangesActionSchema = z.object({});

export const CopyActionSchema = z.object({
	text: z.string(),
});

export const GENUI_ACTION_NAMES = {
	openFile: "OpenFile",
	openChanges: "OpenChanges",
	copy: "Copy",
} as const;

export const GENUI_ACTION_SPECS = [
	{
		name: GENUI_ACTION_NAMES.openFile,
		params: OpenFileActionSchema,
		description: "Open a workspace file in Pi Roam's File pane at an optional 1-based line.",
	},
	{
		name: GENUI_ACTION_NAMES.openChanges,
		params: OpenChangesActionSchema,
		description: "Open Pi Roam's Changes pane for the current repository.",
	},
	{
		name: GENUI_ACTION_NAMES.copy,
		params: CopyActionSchema,
		description: "Copy text to the user's clipboard.",
	},
] as const;

export const DEV_COMPONENT_SPECS = [
	{
		name: "Diff",
		props: DiffPropsSchema,
		description: "Unified code diff with syntax tinting and click-to-open in Pi Files/Changes.",
	},
	{
		name: "Tests",
		props: TestsPropsSchema,
		description: "Test run summary with pass/fail filters, failure messages, and clickable file:line links.",
	},
	{
		name: "Acceptance",
		props: AcceptancePropsSchema,
		description: "Proof-of-done acceptance criteria list with statuses, notes, and clickable evidence links.",
	},
	{
		name: "Decision",
		props: DecisionPropsSchema,
		description: "Interactive weighted criteria comparison matrix with live weight sliders and ranking.",
	},
	{
		name: "GitChanges",
		props: GitChangesPropsSchema,
		description: "Changed git files list with status badges, +/- line counts, and click-to-open diffs.",
	},
	{
		name: "Plan",
		props: PlanPropsSchema,
		description: "Interactive engineering plan with step statuses, risk badges, and clickable file links.",
	},
	{
		name: "CodeTour",
		props: CodeTourPropsSchema,
		description: "Guided multi-file code walkthrough with highlighted lines and click-to-open at line.",
	},
	{
		name: "Mermaid",
		props: MermaidPropsSchema,
		description:
			"Native theme-aware Mermaid SVG diagram (flowchart, sequence, state, ER, class) with crisp connectors, zoom, and scroll.",
	},
] as const;

export type DevComponentName = (typeof DEV_COMPONENT_SPECS)[number]["name"];

export type DiffProps = z.infer<typeof DiffPropsSchema>;
export type TestCase = z.infer<typeof TestCaseSchema>;
export type TestsProps = z.infer<typeof TestsPropsSchema>;
export type AcceptanceItem = z.infer<typeof AcceptanceItemSchema>;
export type AcceptanceProps = z.infer<typeof AcceptancePropsSchema>;
export type DecisionCriterion = z.infer<typeof DecisionCriterionSchema>;
export type DecisionOption = z.infer<typeof DecisionOptionSchema>;
export type DecisionProps = z.infer<typeof DecisionPropsSchema>;
export type GitFile = z.infer<typeof GitFileSchema>;
export type GitChangesProps = z.infer<typeof GitChangesPropsSchema>;
export type PlanStep = z.infer<typeof PlanStepSchema>;
export type PlanProps = z.infer<typeof PlanPropsSchema>;
export type CodeTourStep = z.infer<typeof CodeTourStepSchema>;
export type CodeTourProps = z.infer<typeof CodeTourPropsSchema>;
export type MermaidProps = z.infer<typeof MermaidPropsSchema>;
