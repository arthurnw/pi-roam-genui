// Entry point bundled by scripts/build-openui.mjs into src/generated/openui-web.js.
// Keeps React and Pi Roam packages external so the page uses a single React instance.

import "./style-sheet-element.ts";

export {
	library as baseOpenuiLibrary,
	ThemeProvider,
	type ThemeProviderProps,
} from "@openuidev/intelligent-ui-library";
export {
	type ActionEvent,
	BuiltinActionType,
	type ComponentRenderProps,
	createParser,
	defineAction,
	defineComponent,
	mergeStatements,
	type OpenUIError,
	type ParseResult,
	Renderer,
	useRendererQuery,
} from "@openuidev/react-lang";
