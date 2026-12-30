// Direct-DOM OpenUI library for anw.genui:
// Extends @openuidev/intelligent-ui-library with our 16 dev-native & dashboard React components
// and 3 Pi Roam host actions, removing unsafe arbitrary-HTML/external-media components.

import { type ComponentType, createElement } from "react";
import { AcceptanceView } from "../components/acceptance-view.tsx";
import { AccordionView } from "../components/accordion-view.tsx";
import { ChoicesView } from "../components/choices-view.tsx";
import { CodeTourView } from "../components/code-tour-view.tsx";
import { DecisionView } from "../components/decision-view.tsx";
import { DiffView } from "../components/diff-view.tsx";
import { GitChangesView } from "../components/git-changes-view.tsx";
import { JsonView } from "../components/json-view.tsx";
import { KeyValueView } from "../components/key-value-view.tsx";
import { LocalMediaView } from "../components/local-media-view.tsx";
import { MermaidView } from "../components/mermaid-view.tsx";
import { PlanView } from "../components/plan-view.tsx";
import { SessionCardView } from "../components/session-card-view.tsx";
import { StatView } from "../components/stat-view.tsx";
import { TabsView } from "../components/tabs-view.tsx";
import { TestsView } from "../components/tests-view.tsx";
import { baseOpenuiLibrary, defineAction, defineComponent } from "../generated/openui-web.js";
import {
	DEV_COMPONENT_SPECS,
	type DevComponentName,
	GENUI_ACTION_SPECS,
	REMOVED_OPENUI_COMPONENTS,
} from "./dev-specs.ts";

// Compile-time check that every spec in DEV_COMPONENT_SPECS has a matching React view.
const DEV_COMPONENT_VIEWS: Record<DevComponentName, ComponentType<never>> = {
	Diff: DiffView,
	Tests: TestsView,
	Acceptance: AcceptanceView,
	Decision: DecisionView,
	GitChanges: GitChangesView,
	Plan: PlanView,
	CodeTour: CodeTourView,
	Mermaid: MermaidView,
	LocalMedia: LocalMediaView,
	Choices: ChoicesView,
	SessionCard: SessionCardView,
	Tabs: TabsView,
	Accordion: AccordionView,
	Stat: StatView,
	KeyValue: KeyValueView,
	Json: JsonView,
};

const devComponents = DEV_COMPONENT_SPECS.map((spec) => {
	const View = DEV_COMPONENT_VIEWS[spec.name] as ComponentType<Record<string, unknown>>;
	const passesRenderNode = "passesRenderNode" in spec && spec.passesRenderNode === true;
	return defineComponent({
		name: spec.name,
		props: spec.props,
		description: spec.description,
		component: ({ props, renderNode }) =>
			createElement(
				View,
				passesRenderNode
					? { ...(props as Record<string, unknown>), renderNode }
					: (props as Record<string, unknown>),
			),
	});
});

const genuiActions = GENUI_ACTION_SPECS.map((spec) =>
	defineAction({
		name: spec.name,
		params: spec.params,
		description: spec.description,
	}),
);

export const genuiLibrary = baseOpenuiLibrary.extend({
	components: {
		remove: [...REMOVED_OPENUI_COMPONENTS],
		add: devComponents,
	},
	actions: {
		add: genuiActions,
	},
});
