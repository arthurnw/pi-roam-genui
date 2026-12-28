// Web contract for anw.genui: side-part token for the dedicated Pinned Cards pane.

import { plugin } from "@earendil-works/pi-roam/v1/web";

const genuiWeb = plugin("anw.genui");

/** Session side pane showing pinned GenUI cards. */
export const PinnedCardsPane = genuiWeb.sidePart<undefined>("pinned");
