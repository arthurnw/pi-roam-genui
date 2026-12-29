// Public contract for anw.genui: seeded tool switches, shared card schemas/limits,
// and the typed session-scoped SessionGenui remote.

import {
	arr,
	bool,
	int,
	map,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { genuiPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Shared validation limits and defaults across contract, worker tools, store, and alert watcher. */
export const MAX_CARD_CHARS = 60_000;
export const MAX_ALERT_EXPR_CHARS = 500;
export const MIN_ALERT_INTERVAL_SEC = 5;
export const DEFAULT_ALERT_INTERVAL_SEC = 15;
export const MAX_ALERT_INTERVAL_SEC = 300;

/** Agent tools exposed under `anw__genui__tools`. */
export const GENUI_SWITCHES = ["guide", "draw", "update", "pin", "unpin", "list", "read"] as const;

export type GenuiSwitch = (typeof GENUI_SWITCHES)[number];

/** Seeded configuration kind that enables GenUI tools in sessions. */
export const GenuiToolsKind = genuiPlugin.thing("tools", toolSwitches(GENUI_SWITCHES, "GenUI"));

export const CardState = map(unknown());
export type CardState = Static<typeof CardState>;

export const CardAlert = obj({
	when: str(),
	message: str(),
	intervalSec: int(),
	active: bool(),
	acked: bool(),
	firedAt: nullable(str()),
	lastError: nullable(str()),
});
export type CardAlert = Static<typeof CardAlert>;

export const StoredCard = obj({
	id: str(),
	sessionId: str(),
	conversation: str(),
	title: str(),
	source: str(),
	state: CardState,
	userDirty: bool(),
	pinned: bool(),
	pinOrder: int(),
	inlineShown: bool(),
	alert: nullable(CardAlert),
	revision: int(),
	createdAt: str(),
	updatedAt: str(),
});
export type StoredCard = Static<typeof StoredCard>;

/** Reactive update signal pushed to open clients whenever any card in the session changes. */
export const GenuiSignal = obj({
	revision: int(),
	cardId: opt(str()),
	source: oneOf("agent", "user"),
	updatedAt: str(),
});

export type GenuiSignal = Static<typeof GenuiSignal>;

const CardId = str({ min: 1, max: 80 });
const CardTitle = str({ max: 200 });
const CardSource = str({ max: MAX_CARD_CHARS });
const AlertWhen = str({ max: MAX_ALERT_EXPR_CHARS });
const AlertMessage = str({ max: 300 });
const AlertIntervalSec = int({ min: MIN_ALERT_INTERVAL_SEC, max: MAX_ALERT_INTERVAL_SEC });

/**
 * Session-scoped GenUI server object: live revision signal, pinned card count badge,
 * pending user-edits notice for the worker prompt, and typed card persistence methods.
 */
export const SessionGenui = genuiPlugin.remote("session", {
	version: 4,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		signal: nullable(GenuiSignal),
		pinnedCount: int(),
		alertCount: int(),
		pendingNotice: str(),
	},
	methods: {
		get: method(obj({ id: CardId }), nullable(StoredCard)),
		list: method(obj({ pinnedOnly: opt(bool()) }), arr(StoredCard)),
		upsert: method(
			obj({
				id: opt(CardId),
				conversation: opt(str()),
				title: opt(CardTitle),
				source: CardSource,
				state: opt(CardState),
				pinned: opt(bool()),
				inlineShown: opt(bool()),
				alertWhen: opt(AlertWhen),
				alertMessage: opt(AlertMessage),
				alertIntervalSec: opt(AlertIntervalSec),
			}),
			StoredCard,
		),
		update: method(
			obj({
				id: CardId,
				title: opt(CardTitle),
				source: opt(CardSource),
				state: opt(CardState),
				replaceState: opt(bool()),
				pinned: opt(bool()),
				alertWhen: opt(AlertWhen),
				alertMessage: opt(AlertMessage),
				alertIntervalSec: opt(AlertIntervalSec),
			}),
			StoredCard,
		),
		setUserState: method(
			obj({
				id: CardId,
				state: CardState,
				fallbackSource: opt(CardSource),
				fallbackTitle: opt(CardTitle),
			}),
			StoredCard,
		),
		setPinned: method(
			obj({
				id: CardId,
				pinned: bool(),
				by: oneOf("agent", "user"),
				fallbackSource: opt(CardSource),
				fallbackTitle: opt(CardTitle),
			}),
			StoredCard,
		),
		reorderPinned: method(obj({ ids: arr(CardId) }), arr(StoredCard)),
		reportAlertState: method(
			obj({ id: CardId, matched: bool(), lastError: opt(nullable(str())) }),
			nullable(StoredCard),
		),
		ackAlert: method(obj({ id: CardId }), StoredCard),
		markRead: method(obj({ id: opt(CardId) }), obj({ ok: bool() })),
	},
});
