// Translations for anw.genui.

import { genuiPlugin } from "./plugin.ts";

export const messages = genuiPlugin.messages({
	en: {
		title: "GenUI",
		paneTitle: "Pinned Cards",
		openPane: "Pinned Cards",
		notPresent: "Not present in this session.",
		loading: "Loading…",
		emptyPinned: "No pinned cards in this session yet.",
		emptyPinnedHint: "Pin any inline card from the chat, or ask the agent to pin a live status card here.",
		pin: "Pin to pane",
		unpin: "Unpin",
		refresh: "Refresh live data",
		showSource: "Source",
		hideSource: "Card",
		copySource: "Copy source",
		copied: "Copied",
		openInPane: "Show in pane",
		openChanges: "Open Changes",
		openFile: "Open file",
		settingsNote: "Direct-DOM OpenUI cards inline in chat and pinned in a live session pane.",
		settingsHidden: "Turned off by an admin or higher workspace.",
		switchGuide: "Guide (on-demand component & live-query reference)",
		switchDraw: "Draw inline cards in the transcript",
		switchUpdate: "Update existing cards in place",
		switchPin: "Pin cards to the Pinned Cards pane",
		switchUnpin: "Unpin cards from the Pinned Cards pane",
		switchList: "List session cards and state summaries",
		switchRead: "Read a card's source and user-edited state",
	},
});
