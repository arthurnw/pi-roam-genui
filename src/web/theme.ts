// Maps Pi Roam's Elanor semantic CSS tokens into OpenUI's ThemeProvider light & dark themes.

import type { ThemeProviderProps } from "../generated/openui-web.d.ts";

const color = (name: string) => `var(--semantic-color-${name})`;
const type = (name: string) => `var(--semantic-typography-${name})`;
const ink = (pct: number) => `color-mix(in srgb, ${color("text-primary")} ${pct}%, transparent)`;
const SANS = "var(--semantic-typography-ui-primary-font-family)";
const CORNER = "var(--semantic-dimension-radius-small)";
const SURFACE = "var(--semantic-dimension-radius-medium)";
const SMALL = `400 var(--primitive-dimension-font-size-200)/1.35 ${SANS}`;
const SECOND = `400 var(--semantic-typography-ui-secondary-font-size)/var(--semantic-typography-ui-secondary-line-height) ${SANS}`;
const SECOND_NAMED = `var(--semantic-font-weight-ui-selected) var(--semantic-typography-ui-secondary-font-size)/var(--semantic-typography-ui-secondary-line-height) ${SANS}`;

const BASE_THEME: NonNullable<ThemeProviderProps["lightTheme"]> = {
	background: color("background-canvas"),
	foreground: color("background-canvas"),
	popoverBackground: color("background-surface"),
	sunkLight: "transparent",
	sunk: color("background-fill-secondary"),
	sunkDeep: color("background-fill-secondary-active"),
	elevatedLight: ink(4),
	elevated: color("background-fill-secondary"),
	elevatedStrong: ink(14),
	highlightSubtle: color("background-fill-secondary"),
	highlight: color("background-fill-ghost-neutral-hover"),
	highlightStrong: color("background-fill-ghost-neutral-active"),
	invertedBackground: color("background-fill-primary"),
	infoBackground: color("background-fill-secondary-information"),
	successBackground: color("background-fill-secondary-positive"),
	alertBackground: color("background-fill-secondary-warning"),
	dangerBackground: color("background-fill-secondary-negative"),
	textNeutralPrimary: color("text-primary"),
	textNeutralSecondary: color("text-secondary"),
	textNeutralTertiary: ink(62),
	textNeutralLink: color("text-link"),
	textAccentPrimary: color("text-on-primary-fill"),
	textInfoPrimary: color("text-on-secondary-fill-information"),
	textSuccessPrimary: color("text-on-secondary-fill-positive"),
	textAlertPrimary: color("text-on-secondary-fill-warning"),
	textDangerPrimary: color("text-on-secondary-fill-negative"),
	interactiveAccentDefault: color("background-fill-selected"),
	interactiveAccentHover: `color-mix(in srgb, ${color("background-fill-selected")} 88%, ${color("background-canvas")})`,
	interactiveAccentPressed: `color-mix(in srgb, ${color("background-fill-selected")} 76%, ${color("background-canvas")})`,
	borderDefault: `color-mix(in srgb, ${color("border-secondary")} 75%, transparent)`,
	borderInteractive: color("border-edge"),
	borderInteractiveEmphasis: color("border-primary"),
	borderInteractiveSelected: color("border-information"),
	borderAccent: color("focus-halo"),
	borderDangerEmphasis: color("focus-ring-negative"),
	borderDanger: "transparent",
	radius2xs: "3px",
	radiusXs: "6px",
	radiusS: CORNER,
	radiusM: CORNER,
	radiusL: SURFACE,
	radiusXl: SURFACE,
	radius2xl: SURFACE,
	radius3xl: SURFACE,
	radius4xl: SURFACE,
	spaceL: "12px",
	intelligentMono: "var(--primitive-font-family-mono)",
	intelligentSpaceTight: "2px",
	intelligentSpaceInner: "4px",
	intelligentSpaceGroup: "8px",
	intelligentSpaceGroupLg: "10px",
	intelligentSpaceSection: "12px",
	intelligentControlGap: "6px",
	intelligentFieldGap: "12px",
	intelligentActionGap: "16px",
	intelligentRadiusSm: "6px",
	intelligentRadiusMd: "8px",
	intelligentRadiusLg: "10px",
	intelligentRadiusXl: "10px",
	intelligentMuted: ink(72),
	intelligentFaint: ink(60),
	shadowS: "none",
	shadowM: "none",
	shadowL: "var(--semantic-shadow-popup)",
	shadowXl: "var(--semantic-shadow-popup)",
	shadow2xl: "var(--semantic-shadow-popup)",
	shadow3xl: "var(--semantic-shadow-popup)",
	fontBody: SANS,
	fontHeading: SANS,
	fontLabel: SANS,
	fontNumbers: SANS,
	fontCode: "var(--primitive-font-family-mono)",
	fontVariationRegular: "normal",
	fontVariationMedium: "normal",
	textBodyXs: SMALL,
	textBodySm: SECOND,
	textBodySmHeavy: SECOND_NAMED,
	textBodyDefault: type("ui-primary"),
	textBodyDefaultHeavy: type("ui-label"),
	textLabelXs: SMALL,
	textLabelSm: SECOND,
	textLabelSmHeavy: SECOND_NAMED,
	textLabelDefault: type("ui-primary"),
	textLabelDefaultHeavy: type("ui-label"),
	textNumbersXs: SMALL,
	textNumbersSm: SECOND,
	textNumbersSmHeavy: SECOND_NAMED,
	textNumbersDefault: type("ui-primary"),
	textNumbersDefaultHeavy: type("ui-label"),
	textHeadingXs: type("ui-label"),
};

export const GENUI_LIGHT_THEME = BASE_THEME;
export const GENUI_DARK_THEME = BASE_THEME;

export function currentColorScheme(): "light" | "dark" {
	if (typeof document === "undefined") return "light";
	const attr =
		document.documentElement.getAttribute("data-theme") ??
		document.documentElement.getAttribute("data-color-scheme") ??
		document.documentElement.style.colorScheme;
	if (attr === "dark") return "dark";
	if (attr === "light") return "light";
	if (document.documentElement.classList.contains("dark")) return "dark";
	if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
		return "dark";
	}
	return "light";
}

export function currentThemeSignature(): string {
	const scheme = currentColorScheme();
	if (typeof document === "undefined") return scheme;
	const root = document.documentElement;
	return [
		scheme,
		root.getAttribute("data-theme") ?? "",
		root.getAttribute("data-color-scheme") ?? "",
		root.getAttribute("data-anw-theme") ?? "",
		root.className,
		root.style.cssText,
	].join("|");
}

const schemeListeners = new Set<() => void>();
const themeListeners = new Set<() => void>();
let sharedScheme: "light" | "dark" = "light";
let sharedSignature = "light";
let sharedObserver: MutationObserver | null = null;
let sharedMq: MediaQueryList | null = null;

function handleSchemeMutation(): void {
	const nextScheme = currentColorScheme();
	if (nextScheme !== sharedScheme) {
		sharedScheme = nextScheme;
		for (const fn of schemeListeners) fn();
	}
	const nextSig = currentThemeSignature();
	if (nextSig !== sharedSignature) {
		sharedSignature = nextSig;
		for (const fn of themeListeners) fn();
	}
}

function ensureSharedObserver(): void {
	if (sharedObserver || typeof document === "undefined") return;
	sharedScheme = currentColorScheme();
	sharedSignature = currentThemeSignature();
	sharedObserver = new MutationObserver(handleSchemeMutation);
	sharedObserver.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-theme", "data-color-scheme", "data-anw-theme", "class", "style"],
	});
	sharedMq = typeof window !== "undefined" ? (window.matchMedia?.("(prefers-color-scheme: dark)") ?? null) : null;
	sharedMq?.addEventListener("change", handleSchemeMutation);
}

function releaseSharedObserverIfUnused(): void {
	if (schemeListeners.size > 0 || themeListeners.size > 0) return;
	sharedObserver?.disconnect();
	sharedObserver = null;
	sharedMq?.removeEventListener("change", handleSchemeMutation);
	sharedMq = null;
}

export function subscribeColorScheme(onChange: () => void): () => void {
	if (typeof document === "undefined") return () => {};
	ensureSharedObserver();
	schemeListeners.add(onChange);
	return () => {
		schemeListeners.delete(onChange);
		releaseSharedObserverIfUnused();
	};
}

export function subscribeThemeSignature(onChange: () => void): () => void {
	if (typeof document === "undefined") return () => {};
	ensureSharedObserver();
	themeListeners.add(onChange);
	return () => {
		themeListeners.delete(onChange);
		releaseSharedObserverIfUnused();
	};
}
