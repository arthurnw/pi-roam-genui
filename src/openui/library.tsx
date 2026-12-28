// Direct-DOM OpenUI library for anw.genui:
// Extends @openuidev/intelligent-ui-library with our 7 dev-native React components
// and 3 Pi Roam host actions, removing unsafe arbitrary-HTML/external-media components.

import { createElement } from "react";
import {
	AcceptanceView,
	CodeTourView,
	DecisionView,
	DiffView,
	GitChangesView,
	PlanView,
	TestsView,
} from "../components/dev-components.tsx";
import { baseOpenuiLibrary, defineAction, defineComponent } from "../generated/openui-web.js";
import {
	AcceptancePropsSchema,
	CodeTourPropsSchema,
	CopyActionSchema,
	DecisionPropsSchema,
	DiffPropsSchema,
	GitChangesPropsSchema,
	OpenChangesActionSchema,
	OpenFileActionSchema,
	PlanPropsSchema,
	REMOVED_OPENUI_COMPONENTS,
	TestsPropsSchema,
} from "./dev-specs.ts";

export const OpenFileAction = defineAction({
	name: "OpenFile",
	params: OpenFileActionSchema,
	description: "Open a workspace file in Pi Roam's File pane at an optional 1-based line.",
});

export const OpenChangesAction = defineAction({
	name: "OpenChanges",
	params: OpenChangesActionSchema,
	description: "Open Pi Roam's Changes pane for the current repository.",
});

export const CopyAction = defineAction({
	name: "Copy",
	params: CopyActionSchema,
	description: "Copy text to the clipboard.",
});

const DiffComponent = defineComponent({
	name: "Diff",
	props: DiffPropsSchema,
	description: "Unified code diff viewer with click-to-open in Pi Files/Changes.",
	component: ({ props }) => createElement(DiffView, props),
});

const TestsComponent = defineComponent({
	name: "Tests",
	props: TestsPropsSchema,
	description: "Test run report with pass/fail filters and clickable file:line links.",
	component: ({ props }) => createElement(TestsView, props),
});

const AcceptanceComponent = defineComponent({
	name: "Acceptance",
	props: AcceptancePropsSchema,
	description: "Proof-of-done acceptance checklist with statuses and clickable evidence.",
	component: ({ props }) => createElement(AcceptanceView, props),
});

const DecisionComponent = defineComponent({
	name: "Decision",
	props: DecisionPropsSchema,
	description: "Interactive weighted decision matrix with live weight sliders.",
	component: ({ props }) => createElement(DecisionView, props),
});

const GitChangesComponent = defineComponent({
	name: "GitChanges",
	props: GitChangesPropsSchema,
	description: "Changed git files list with status badges, line counts, and click-to-open.",
	component: ({ props }) => createElement(GitChangesView, props),
});

const PlanComponent = defineComponent({
	name: "Plan",
	props: PlanPropsSchema,
	description: "Interactive engineering plan with step statuses, risk badges, and file links.",
	component: ({ props }) => createElement(PlanView, props),
});

const CodeTourComponent = defineComponent({
	name: "CodeTour",
	props: CodeTourPropsSchema,
	description: "Guided multi-file code walkthrough with highlighted lines and click-to-open.",
	component: ({ props }) => createElement(CodeTourView, props),
});

export const genuiLibrary = baseOpenuiLibrary.extend({
	components: {
		remove: [...REMOVED_OPENUI_COMPONENTS],
		add: [
			DiffComponent,
			TestsComponent,
			AcceptanceComponent,
			DecisionComponent,
			GitChangesComponent,
			PlanComponent,
			CodeTourComponent,
		],
	},
	actions: {
		add: [OpenFileAction, OpenChangesAction, CopyAction],
	},
});
