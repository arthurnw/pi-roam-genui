import type * as IntelligentUI from "@openuidev/intelligent-ui-library";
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
