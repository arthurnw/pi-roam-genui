// Server facet for anw.genui: SQLite-backed GenuiStore (node:sqlite),
// live cross-device sync via Chord's SessionGenui remote, seeded GenuiToolsKind switches,
// and automatic cleanup on permanent session deletion (SessionRemoved).

import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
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
import { callerOfPrincipal, givesTo, Http } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { GENUI_SWITCHES, type GenuiSignal, GenuiToolsKind, SessionGenui, type StoredCard } from "./contract.ts";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";
import { MERMAID_SCRIPT_PATH } from "./routes.ts";
import { validateAlertExpression } from "./src/openui/alert-expr.ts";
import { GenuiStore } from "./src/store.ts";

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

type SessionListener = (signal: GenuiSignal | null, pinnedCount: number, alertCount: number, notice: string) => void;

let mermaidBytesPromise: Promise<Uint8Array> | null = null;

function loadMermaidBundle(): Promise<Uint8Array> {
	if (!mermaidBytesPromise) {
		const filePath = pluginFile("node_modules/mermaid/dist/mermaid.min.js");
		mermaidBytesPromise = readFile(filePath).then(
			(buf) => new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
			(err) => {
				mermaidBytesPromise = null;
				throw err;
			},
		);
	}
	return mermaidBytesPromise;
}

export function mermaidHttpContribution(loadBundle: () => Promise<Uint8Array> = loadMermaidBundle) {
	return {
		scripts: [MERMAID_SCRIPT_PATH],
		routes: {
			[`GET ${MERMAID_SCRIPT_PATH}`]: {
				public: true as const,
				handler: async () => {
					const bytes = await loadBundle();
					return {
						kind: "bytes" as const,
						mime: "application/javascript; charset=utf-8",
						size: bytes.byteLength,
						headers: { "Cache-Control": "public, max-age=86400" },
						read: async (offset: number, length: number) => bytes.subarray(offset, offset + length),
					};
				},
			},
		},
	};
}

export default defineFacet((host, self) => {
	serveToolSwitches(host, GenuiToolsKind, GENUI_SWITCHES, GenuiSwitches);

	self.contribute(Http, mermaidHttpContribution());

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

				get: async ({ id }) => store.getCard(session, id),

				list: async ({ pinnedOnly }) => store.listCards(session, { pinnedOnly: pinnedOnly === true }),

				upsert: async (args) => {
					if (args.alertWhen !== undefined) {
						const err = validateAlertExpression(args.alertWhen);
						if (err) throw invalid("args", `genui: invalid alertWhen: ${err}`);
					}
					const card = store.upsertCard({ sessionId: session, ...args });
					notify(session, "agent", card);
					return card;
				},

				update: async (args) => {
					if (args.alertWhen !== undefined) {
						const err = validateAlertExpression(args.alertWhen);
						if (err) throw invalid("args", `genui: invalid alertWhen: ${err}`);
					}
					const card = store.updateCard({ sessionId: session, ...args });
					if (!card) throw invalid("args", `genui: card "${args.id}" not found`);
					notify(session, "agent", card);
					return card;
				},

				setUserState: async ({ id, state, fallbackSource, fallbackTitle }) => {
					let card = store.setUserState(session, id, state);
					// If an older inline card entry wasn't in SQLite yet, seed it from fallback source.
					if (!card && fallbackSource !== undefined) {
						store.upsertCard({
							sessionId: session,
							id,
							title: fallbackTitle ?? "",
							source: fallbackSource,
							state,
						});
						card = store.setUserState(session, id, state);
					}
					if (!card) throw invalid("args", `genui: card "${id}" not found`);
					notify(session, "user", card);
					return card;
				},

				setPinned: async ({ id, pinned, by, fallbackSource, fallbackTitle }) => {
					let card = store.setPinned(session, id, pinned);
					if (!card && pinned && fallbackSource !== undefined) {
						card = store.upsertCard({
							sessionId: session,
							id,
							title: fallbackTitle ?? "",
							source: fallbackSource,
							pinned: true,
						});
					}
					if (!card) throw invalid("args", `genui: card "${id}" not found`);
					notify(session, by, card);
					return card;
				},

				reorderPinned: async ({ ids }) => {
					const cards = store.reorderPinned(session, ids);
					notify(session, "user", null);
					return cards;
				},

				reportAlertState: async ({ id, matched, lastError }) => {
					const res = store.reportAlertState(session, id, matched, lastError ?? null);
					if (!res) return null;
					if (res.changed) notify(session, "agent", res.card);
					return res.card;
				},

				ackAlert: async ({ id }) => {
					const card = store.ackAlert(session, id);
					if (!card) throw invalid("args", `genui: card "${id}" not found`);
					notify(session, "user", card);
					return card;
				},

				markRead: async ({ id }) => {
					store.markAgentRead(session, id);
					notify(session, "agent", null);
					return { ok: true };
				},
			};
		},
		{ admit: admitPresent },
	);
});
