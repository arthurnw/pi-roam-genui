// Background watcher for pinned GenUI card alerts + floating in-app toast portal.
// Runs while the session is open (even when the Pinned Cards pane is closed), using the viewer's
// own Pi Roam permissions for Query("git" | "file" | "session"). Never wakes the agent.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { BellRing, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_ALERT_INTERVAL_SEC, MIN_ALERT_INTERVAL_SEC, SessionGenui, type StoredCard } from "../../contract.ts";
import { PinnedCardsPane } from "../../contract.web.ts";
import { evaluateAlertExpression } from "../openui/alert-expr.ts";
import { extractQueryStatements } from "../openui/query-extract.ts";
import { useLiveHostTools } from "./live-tools.ts";

const WATCH_MEMBERS = ["signal", "pinnedCount", "alertCount"] as const;

// Ensure at most one active alert watcher & toast portal per session even if multiple surfaces mount,
// with clean handoff if the current owner unmounts.
const mountedWatchers = new Map<string, symbol>();
const watcherListeners = new Map<string, Set<() => void>>();

function notifyWatcherChange(session: string): void {
	const set = watcherListeners.get(session);
	if (!set) return;
	for (const fn of set) fn();
}

export function PinnedAlertWatcher({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const tokenRef = useRef<symbol | null>(null);
	if (tokenRef.current === null) tokenRef.current = Symbol("genui-alert-watcher");
	const [isOwner, setIsOwner] = useState(false);

	useEffect(() => {
		const token = tokenRef.current!;
		const claim = () => {
			if (!mountedWatchers.has(session)) {
				mountedWatchers.set(session, token);
			}
			setIsOwner(mountedWatchers.get(session) === token);
		};
		let set = watcherListeners.get(session);
		if (!set) {
			set = new Set();
			watcherListeners.set(session, set);
		}
		set.add(claim);
		claim();
		return () => {
			set.delete(claim);
			if (set.size === 0) watcherListeners.delete(session);
			if (mountedWatchers.get(session) === token) {
				mountedWatchers.delete(session);
				notifyWatcherChange(session);
			}
		};
	}, [session]);

	if (!isOwner) return null;
	return <PinnedAlertWatcherActive conversation={conversation} session={session} />;
}

function PinnedAlertWatcherActive({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const { overlap } = useAction();
	const side = useSessionSide();
	const hold = useHeld(SessionGenui, { session }, WATCH_MEMBERS);
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;
	const signal = hold.kind === "ready" ? hold.held.data.signal : null;
	const { toolProvider } = useLiveHostTools(session, conversation);

	const [pinnedCards, setPinnedCards] = useState<StoredCard[]>([]);
	const lastCheckedRef = useRef<Map<string, number>>(new Map());
	const notifiedRef = useRef<Set<string>>(new Set());

	const fetchPinned = useCallback(async () => {
		if (!plain) return;
		const res = await overlap((ctx) => plain.list({ pinnedOnly: true }, ctx));
		if (res.kind === "done") {
			setPinnedCards(res.value);
		}
	}, [plain, overlap]);

	useEffect(() => {
		if (!plain) return;
		if (signal?.revision !== undefined || signal === null) {
			void fetchPinned();
		}
	}, [plain, signal, fetchPinned]);

	const alertCards = useMemo(() => pinnedCards.filter((c) => Boolean(c.alert?.when)), [pinnedCards]);

	// Poll live data for each pinned card with an alertWhen expression.
	useEffect(() => {
		if (!plain || alertCards.length === 0) return;
		let cancelled = false;

		const evaluateCard = async (card: StoredCard): Promise<boolean> => {
			if (!card.alert?.when || cancelled) return false;
			const queries = extractQueryStatements(card.source);
			const scope: Record<string, unknown> = { state: card.state };
			const reportError = (lastError: string) =>
				overlap((ctx) => plain.reportAlertState({ id: card.id, matched: false, lastError }, ctx));

			for (const q of queries) {
				const fn = toolProvider[q.tool];
				if (!fn) {
					await reportError(`Unknown query tool "${q.tool}"`);
					return false;
				}
				try {
					const data = await fn(q.args);
					// Skip reporting matched change on transient fetch failures (leave previous alert state untouched).
					if (data && typeof data === "object" && (data as { ok?: boolean }).ok === false) {
						const errMsg = String((data as { error?: unknown }).error ?? `${q.tool} query returned ok: false`);
						await reportError(errMsg);
						return false;
					}
					scope[q.ident] = data;
				} catch (err) {
					await reportError(err instanceof Error ? err.message : String(err));
					return false;
				}
			}

			let matched = false;
			try {
				matched = evaluateAlertExpression(card.alert.when, scope);
			} catch (err) {
				await reportError(err instanceof Error ? err.message : String(err));
				return true;
			}

			if (cancelled) return true;
			if (matched === card.alert.active && !card.alert.lastError) return true;
			await overlap((ctx) => plain.reportAlertState({ id: card.id, matched }, ctx));
			return true;
		};

		const inFlight = new Set<string>();
		const tick = () => {
			const now = Date.now();
			for (const card of alertCards) {
				if (inFlight.has(card.id)) continue;
				const intervalMs =
					Math.max(MIN_ALERT_INTERVAL_SEC, card.alert?.intervalSec ?? DEFAULT_ALERT_INTERVAL_SEC) * 1000;
				const last = lastCheckedRef.current.get(card.id) ?? 0;
				if (now - last >= intervalMs) {
					inFlight.add(card.id);
					void evaluateCard(card)
						.then((ok) => {
							if (ok) lastCheckedRef.current.set(card.id, Date.now());
						})
						.finally(() => {
							inFlight.delete(card.id);
						});
				}
			}
		};

		// Evaluate promptly on mount/update, then check every 2s against each card's intervalSec.
		const initialTimer = setTimeout(tick, 800);
		const pollTimer = setInterval(tick, 2000);
		return () => {
			cancelled = true;
			clearTimeout(initialTimer);
			clearInterval(pollTimer);
		};
	}, [plain, alertCards, toolProvider, overlap]);

	const activeUnacked = useMemo(() => alertCards.filter((c) => c.alert?.active && !c.alert?.acked), [alertCards]);

	// Optional browser desktop notification when tab is backgrounded and permission is already granted.
	useEffect(() => {
		if (typeof document === "undefined" || typeof Notification === "undefined") return;
		if (!document.hidden || Notification.permission !== "granted") return;
		for (const card of activeUnacked) {
			const key = `${card.id}:${card.alert?.firedAt ?? ""}`;
			if (notifiedRef.current.has(key)) continue;
			notifiedRef.current.add(key);
			try {
				const n = new Notification(card.title || `GenUI Alert (${card.id})`, {
					body: card.alert?.message || `Condition met: ${card.alert?.when}`,
				});
				n.onclick = () => {
					window.focus();
					side?.open(PinnedCardsPane, undefined);
					n.close();
				};
			} catch {
				// Ignore desktop notification errors.
			}
		}
	}, [activeUnacked, side]);

	const dismiss = useCallback(
		(cardId: string) => {
			if (!plain) return;
			void overlap((ctx) => plain.ackAlert({ id: cardId }, ctx)).then(() => fetchPinned());
		},
		[plain, overlap, fetchPinned],
	);

	if (activeUnacked.length === 0 || typeof document === "undefined") return null;

	return createPortal(
		<output aria-live="polite" className="anw-genui-toast-stack">
			{activeUnacked.slice(0, 3).map((card) => (
				<div className="anw-genui-toast" key={card.id}>
					<div className="anw-genui-toast-icon">
						<BellRing size={15} />
					</div>
					<div className="anw-genui-toast-body">
						<div className="anw-genui-toast-title">{card.title || card.id}</div>
						<div className="anw-genui-toast-msg">
							{card.alert?.message || `Condition met: ${card.alert?.when}`}
						</div>
					</div>
					<div className="anw-genui-toast-actions">
						<button
							className="anw-genui-toast-open"
							onClick={() => side?.open(PinnedCardsPane, undefined)}
							type="button"
						>
							Open
						</button>
						<button
							aria-label="Dismiss alert"
							className="anw-genui-toast-close"
							onClick={() => dismiss(card.id)}
							title="Dismiss"
							type="button"
						>
							<X size={13} />
						</button>
					</div>
				</div>
			))}
		</output>,
		document.body,
	);
}
