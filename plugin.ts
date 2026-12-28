// Plugin identity and transcript entry kind for anw.genui.

import { type JsonValue, plugin } from "@earendil-works/pi-roam/v1";

export const genuiPlugin = plugin("anw.genui");

/** Data stored on an inline transcript card entry. Live updates and user state sync via SessionGenui. */
export type GenuiCardEntryData = {
	readonly cardId: string;
	readonly title: string;
	/** Initial OpenUI Lang snapshot so archived/offline entries still render if server state is cleared. */
	readonly source: string;
	readonly [key: string]: JsonValue;
};

/** Transcript entry drawn inline by web.tsx via entryRenderer. */
export const GenuiCardEntry = genuiPlugin.entry<GenuiCardEntryData>("card");
