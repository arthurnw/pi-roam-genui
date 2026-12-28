// Server facet for anw.genui: SQLite-backed GenuiStore (node:sqlite),
// live cross-device sync via Chord's SessionGenui remote, seeded GenuiToolsKind switches,
// and automatic cleanup on permanent session deletion (SessionRemoved).

import os from "node:os";
import path from "node:path";
import {
	type Admission,
	type AdmitSelf,
	allow,
	contribute,
	defineFacet,
	deny,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, givesTo } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { GENUI_SWITCHES, type GenuiSignal, GenuiToolsKind, SessionGenui } from "./contract.ts";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";
import { GenuiStore, type StoredCard } from "./src/store.ts";

const GenuiSwitches = genuiPlugin.thingValue(GenuiToolsKind, "switches", switchesValue(GENUI_SWITCHES));

const NOT_HERE: Admission<never> = deny("genui: not present in this session", messages.message("notPresent"));
const PRESENT: Admission<Record<string, never>> = allow({});

function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}

function defaultDbPath(): string {
	const xdg = process.env.XDG_CONFIG_HOME?.trim();
	const base = xdg || path.join(os.homedir(), ".config");
	return path.join(base, "pi", "genui", "genui.db");
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

type SessionListener = (signal: GenuiSignal | null, pinnedCount: number, alertCount: number, notice: string) => void;

export default defineFacet((host, self) => {
	serveToolSwitches(host, GenuiToolsKind, GENUI_SWITCHES, GenuiSwitches);

	const store = new GenuiStore(defaultDbPath());
	const listeners = new Map<string, Set<SessionListener>>();

	contribute(host, genuiPlugin.id("db-life"), (own) => {
		own.open(
			async () => store,
			(s) => {
				listeners.clear();
				s.close();
			},
		);
	});

	const notify = (sessionId: string, source: "agent" | "user", card: StoredCard | null) => {
		const pinnedCount = store.countPinned(sessionId);
		const alertCount = store.countActiveAlerts(sessionId);
		const notice = store.formatPendingNotice(sessionId);
		const signal: GenuiSignal = {
			revision: card ? card.revision : Date.now() % 1_000_000_000,
			...(card ? { cardId: card.id } : {}),
			source,
			updatedAt: card?.updatedAt ?? new Date().toISOString(),
		};
		const set = listeners.get(sessionId);
		if (!set) return;
		for (const fn of set) fn(signal, pinnedCount, alertCount, notice);
	};

	self.contribute(SessionRemoved, async (session) => {
		store.deleteSession(session);
		notify(session, "user", null);
	});

	host.serve(
		SessionGenui,
		({ session }, _principal, _admitted, objSelf) => {
			const signal = objSelf.writable<GenuiSignal | null>(null);
			const pinnedCount = objSelf.writable<number>(store.countPinned(session));
			const alertCount = objSelf.writable<number>(store.countActiveAlerts(session));
			const pendingNotice = objSelf.writable<string>(store.formatPendingNotice(session));

			const onUpdate: SessionListener = (nextSignal, nextPinnedCount, nextAlertCount, nextNotice) => {
				signal.set(nextSignal);
				pinnedCount.set(nextPinnedCount);
				alertCount.set(nextAlertCount);
				pendingNotice.set(nextNotice);
			};

			objSelf.open(
				async () => {
					let set = listeners.get(session);
					if (!set) {
						set = new Set();
						listeners.set(session, set);
					}
					set.add(onUpdate);
					return set;
				},
				(set) => {
					set.delete(onUpdate);
					if (set.size === 0) listeners.delete(session);
				},
			);

			return {
				signal: objSelf.derive([signal], ([v]) => v),
				pinnedCount: objSelf.derive([pinnedCount], ([v]) => v),
				alertCount: objSelf.derive([alertCount], ([v]) => v),
				pendingNotice: objSelf.derive([pendingNotice], ([v]) => v),
				rpc: async ({ op, args }) => {
					const a = asRecord(args) ?? {};
					switch (op) {
						case "get": {
							const id = String(a.id ?? "");
							if (!id) throw invalid("args", "genui: id is required");
							return store.getCard(session, id);
						}
						case "list": {
							return store.listCards(session, { pinnedOnly: a.pinnedOnly === true });
						}
						case "upsert": {
							const card = store.upsertCard({
								sessionId: session,
								...(typeof a.id === "string" && a.id.trim() ? { id: a.id.trim() } : {}),
								...(typeof a.conversation === "string" ? { conversation: a.conversation } : {}),
								...(typeof a.title === "string" ? { title: a.title } : {}),
								source: String(a.source ?? ""),
								...(asRecord(a.state) ? { state: asRecord(a.state) } : {}),
								...(typeof a.pinned === "boolean" ? { pinned: a.pinned } : {}),
								...(typeof a.inlineShown === "boolean" ? { inlineShown: a.inlineShown } : {}),
								...(typeof a.alertWhen === "string" ? { alertWhen: a.alertWhen } : {}),
								...(typeof a.alertMessage === "string" ? { alertMessage: a.alertMessage } : {}),
								...(typeof a.alertIntervalSec === "number" ? { alertIntervalSec: a.alertIntervalSec } : {}),
							});
							notify(session, "agent", card);
							return card;
						}
						case "update": {
							const id = String(a.id ?? "");
							if (!id) throw invalid("args", "genui: id is required");
							const card = store.updateCard({
								sessionId: session,
								id,
								...(typeof a.title === "string" ? { title: a.title } : {}),
								...(typeof a.source === "string" ? { source: a.source } : {}),
								...(asRecord(a.state) ? { state: asRecord(a.state) } : {}),
								...(typeof a.replaceState === "boolean" ? { replaceState: a.replaceState } : {}),
								...(typeof a.pinned === "boolean" ? { pinned: a.pinned } : {}),
								...(typeof a.alertWhen === "string" ? { alertWhen: a.alertWhen } : {}),
								...(typeof a.alertMessage === "string" ? { alertMessage: a.alertMessage } : {}),
								...(typeof a.alertIntervalSec === "number" ? { alertIntervalSec: a.alertIntervalSec } : {}),
							});
							if (!card) throw invalid("args", `genui: card "${id}" not found`);
							notify(session, "agent", card);
							return card;
						}
						case "setUserState": {
							const id = String(a.id ?? "");
							if (!id) throw invalid("args", "genui: id is required");
							const state = asRecord(a.state);
							if (!state) throw invalid("args", "genui: state object is required");
							let card = store.setUserState(session, id, state);
							// If an older inline card entry wasn't in SQLite yet, seed it from fallback source.
							if (!card && typeof a.fallbackSource === "string") {
								card = store.upsertCard({
									sessionId: session,
									id,
									title: typeof a.fallbackTitle === "string" ? a.fallbackTitle : "",
									source: a.fallbackSource,
									state,
								});
								card = store.setUserState(session, id, state);
							}
							if (!card) throw invalid("args", `genui: card "${id}" not found`);
							notify(session, "user", card);
							return card;
						}
						case "setPinned": {
							const id = String(a.id ?? "");
							if (!id) throw invalid("args", "genui: id is required");
							const pinned = a.pinned === true;
							let card = store.setPinned(session, id, pinned);
							if (!card && pinned && typeof a.fallbackSource === "string") {
								card = store.upsertCard({
									sessionId: session,
									id,
									title: typeof a.fallbackTitle === "string" ? a.fallbackTitle : "",
									source: a.fallbackSource,
									pinned: true,
								});
							}
							if (!card) throw invalid("args", `genui: card "${id}" not found`);
							notify(session, a.by === "agent" ? "agent" : "user", card);
							return card;
						}
						case "reportAlertState": {
							const id = String(a.id ?? "");
							if (!id) throw invalid("args", "genui: id is required");
							const lastError = typeof a.lastError === "string" ? a.lastError : null;
							const res = store.reportAlertState(session, id, a.matched === true, lastError);
							if (!res) return null;
							if (res.changed) notify(session, "agent", res.card);
							return res.card;
						}
						case "ackAlert": {
							const id = String(a.id ?? "");
							if (!id) throw invalid("args", "genui: id is required");
							const card = store.ackAlert(session, id);
							if (!card) throw invalid("args", `genui: card "${id}" not found`);
							notify(session, "user", card);
							return card;
						}
						case "markRead": {
							store.markAgentRead(session, typeof a.id === "string" ? a.id : undefined);
							notify(session, "agent", null);
							return { ok: true };
						}
						default:
							throw invalid("args", `genui: unknown op "${op}"`);
					}
				},
			};
		},
		{ admit: admitPresent },
	);
});
