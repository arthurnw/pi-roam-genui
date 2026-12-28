// Public contract for anw.genui: seeded tool switches and the session-scoped SessionGenui remote.

import {
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { genuiPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Agent tools exposed under `anw__genui__tools`. */
export const GENUI_SWITCHES = ["guide", "draw", "update", "pin", "unpin", "list", "read"] as const;

export type GenuiSwitch = (typeof GENUI_SWITCHES)[number];

/** Seeded configuration kind that enables GenUI tools in sessions. */
export const GenuiToolsKind = genuiPlugin.thing("tools", toolSwitches(GENUI_SWITCHES, "GenUI"));

/** Reactive update signal pushed to open clients whenever any card in the session changes. */
export const GenuiSignal = obj({
	revision: int(),
	cardId: opt(str()),
	source: oneOf("agent", "user"),
	updatedAt: str(),
});

export type GenuiSignal = Static<typeof GenuiSignal>;

/**
 * Session-scoped GenUI server object: live revision signal, pinned card count badge,
 * pending user-edits notice for the worker prompt, and RPC dispatcher.
 */
export const SessionGenui = genuiPlugin.remote("session", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		signal: union([GenuiSignal, nul()]),
		pinnedCount: int(),
		alertCount: int(),
		pendingNotice: str(),
	},
	methods: {
		rpc: method(obj({ op: str({ min: 1, max: 64 }), args: unknown() }), unknown()),
	},
});
