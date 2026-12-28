// Page facet for anw.genui:
// - Registers inline transcript entryRenderer for GenuiCardEntry
// - Registers dedicated PinnedCardsPane side-part + session header/titlebar pin button with live count & alert watcher
// - Registers GenuiToolsKind switches page in Settings

import { IconButton } from "@earendil-works/elanor-react";
import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	NotAvailable,
	useAction,
	useHeld,
	useMessages,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import {
	type ComposerButtonProps,
	composerPart,
	type EntryRendererProps,
	entryRenderer,
	SessionParts,
	type SidePartProps,
	sidePart,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { BellRing, Pin } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { GENUI_SWITCHES, GenuiToolsKind, SessionGenui } from "./contract.ts";
import { PinnedCardsPane } from "./contract.web.ts";
import "./genui.css";
import { messages } from "./messages.ts";
import { GenuiCardEntry, type GenuiCardEntryData, genuiPlugin } from "./plugin.ts";
import type { StoredCard } from "./src/store.ts";
import { PinnedAlertWatcher } from "./src/web/alert-watcher.tsx";
import { CardSurface } from "./src/web/card-surface.tsx";

const SIGNAL_MEMBERS = ["signal", "pinnedCount", "alertCount"] as const;
const HEADER_MEMBERS = ["pinnedCount", "alertCount"] as const;

function PinnedIcon() {
	return <Pin size={15} />;
}

/** Inline transcript card renderer backed by live SessionGenui state (falls back to entry snapshot). */
function GenuiTranscriptEntry({ entry, session, conversation }: EntryRendererProps<GenuiCardEntryData>) {
	const { cardId, title: initialTitle, source: initialSource } = entry.data;
	const { overlap } = useAction();
	const hold = useHeld(SessionGenui, { session }, SIGNAL_MEMBERS);
	const signal = hold.kind === "ready" ? hold.held.data.signal : null;
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;

	const [card, setCard] = useState<StoredCard | null>(null);

	const fetchCard = useCallback(async () => {
		if (!plain) return;
		const res = await overlap((ctx) => plain.rpc({ op: "get", args: { id: cardId } }, ctx));
		if (res.kind === "done" && res.value) {
			setCard(res.value as StoredCard);
		}
	}, [plain, cardId, overlap]);

	useEffect(() => {
		if (!plain) return;
		if (signal?.cardId && signal.cardId !== cardId) return;
		void fetchCard();
	}, [plain, signal, cardId, fetchCard]);

	const handlePersistState = useCallback(
		(patch: Record<string, unknown>) => {
			if (!plain) return;
			void overlap((ctx) =>
				plain.rpc(
					{
						op: "setUserState",
						args: {
							id: cardId,
							state: patch,
							fallbackSource: initialSource,
							fallbackTitle: initialTitle,
						},
					},
					ctx,
				),
			);
		},
		[plain, cardId, initialSource, initialTitle, overlap],
	);

	const handleTogglePin = useCallback(
		(nextPinned: boolean) => {
			if (!plain) return;
			void overlap((ctx) =>
				plain.rpc(
					{
						op: "setPinned",
						args: {
							id: cardId,
							pinned: nextPinned,
							by: "user",
							fallbackSource: initialSource,
							fallbackTitle: initialTitle,
						},
					},
					ctx,
				),
			).then((res) => {
				if (res.kind === "done" && res.value) setCard(res.value as StoredCard);
			});
		},
		[plain, cardId, initialSource, initialTitle, overlap],
	);

	const handleDismissAlert = useCallback(() => {
		if (!plain) return;
		void overlap((ctx) => plain.rpc({ op: "ackAlert", args: { id: cardId } }, ctx)).then((res) => {
			if (res.kind === "done" && res.value) setCard(res.value as StoredCard);
		});
	}, [plain, cardId, overlap]);

	return (
		<CardSurface
			alert={card?.alert ?? null}
			cardId={cardId}
			conversation={conversation}
			onDismissAlert={handleDismissAlert}
			onPersistState={handlePersistState}
			onTogglePin={handleTogglePin}
			pinned={card?.pinned ?? false}
			revision={card?.revision ?? 1}
			serverState={card?.state ?? {}}
			session={session}
			source={card?.source ?? initialSource}
			surface="inline"
			title={card?.title ?? initialTitle}
		/>
	);
}

/** Dedicated session side pane showing all pinned GenUI cards, live-synced across devices. */
function PinnedCardsPaneView({ session, conversation }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const { overlap } = useAction();
	const hold = useHeld(SessionGenui, { session }, SIGNAL_MEMBERS);
	const signal = hold.kind === "ready" ? hold.held.data.signal : null;
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;

	const [cards, setCards] = useState<StoredCard[]>([]);
	const [loaded, setLoaded] = useState(false);

	const fetchPinned = useCallback(async () => {
		if (!plain) return;
		const res = await overlap((ctx) => plain.rpc({ op: "list", args: { pinnedOnly: true } }, ctx));
		if (res.kind === "done") {
			setCards(Array.isArray(res.value) ? (res.value as StoredCard[]) : []);
		}
		setLoaded(true);
	}, [plain, overlap]);

	useEffect(() => {
		if (!plain) return;
		if (signal?.revision !== undefined || signal === null) {
			void fetchPinned();
		}
	}, [plain, signal, fetchPinned]);

	if (hold.kind === "loading") return <div className="anw-genui-pane-status">{t("loading")}</div>;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;

	return (
		<div className="anw-genui-pane">
			{loaded && cards.length === 0 ? (
				<div className="anw-genui-pane-empty">
					<Pin size={20} />
					<div className="anw-genui-pane-empty-title">{t("emptyPinned")}</div>
					<div className="anw-genui-pane-empty-hint">{t("emptyPinnedHint")}</div>
				</div>
			) : (
				<div className="anw-genui-pane-list">
					{cards.map((card) => {
						const cardConv = (card.conversation || conversation) as ConversationKey;
						return (
							<CardSurface
								alert={card.alert}
								cardId={card.id}
								conversation={cardConv}
								key={card.id}
								onDismissAlert={() => {
									if (!plain) return;
									void overlap((ctx) => plain.rpc({ op: "ackAlert", args: { id: card.id } }, ctx)).then(() =>
										fetchPinned(),
									);
								}}
								onPersistState={(patch) => {
									if (!plain) return;
									void overlap((ctx) =>
										plain.rpc({ op: "setUserState", args: { id: card.id, state: patch } }, ctx),
									);
								}}
								onTogglePin={(nextPinned) => {
									if (!plain) return;
									void overlap((ctx) =>
										plain.rpc(
											{ op: "setPinned", args: { id: card.id, pinned: nextPinned, by: "user" } },
											ctx,
										),
									).then(() => fetchPinned());
								}}
								pinned={card.pinned}
								revision={card.revision}
								serverState={card.state}
								session={session}
								source={card.source}
								surface="pinned"
								title={card.title || card.id}
							/>
						);
					})}
				</div>
			)}
		</div>
	);
}

function PinnedHeaderButton({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const hold = useHeld(SessionGenui, { session }, HEADER_MEMBERS);
	const pinnedCount = hold.kind === "ready" ? hold.held.data.pinnedCount : 0;
	const alertCount = hold.kind === "ready" ? hold.held.data.alertCount : 0;

	if (!side) return null;
	const label =
		alertCount > 0
			? `${t("openPane")} (${pinnedCount} pinned, ${alertCount} alert${alertCount === 1 ? "" : "s"})`
			: pinnedCount > 0
				? `${t("openPane")} (${pinnedCount})`
				: t("openPane");
	return (
		<>
			<PinnedAlertWatcher conversation={conversation} session={session} />
			<button
				aria-label={label}
				className={`anw-genui-header-btn ${alertCount > 0 ? "has-alert" : ""}`}
				data-genui-pinned-open=""
				onClick={() => side.open(PinnedCardsPane, undefined)}
				title={label}
				type="button"
			>
				{alertCount > 0 ? <BellRing size={14} /> : <Pin size={14} />}
				{alertCount > 0 ? (
					<span className="anw-genui-header-badge is-alert">{alertCount}</span>
				) : pinnedCount > 0 ? (
					<span className="anw-genui-header-badge">{pinnedCount}</span>
				) : null}
			</button>
		</>
	);
}

function PinnedTitleBarButton({ where }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const session = where.session;
	const conversation = where.conversation;
	const hold = useHeld(SessionGenui, session ? { session } : undefined, HEADER_MEMBERS);
	const pinnedCount = hold.kind === "ready" ? hold.held.data.pinnedCount : 0;
	const alertCount = hold.kind === "ready" ? hold.held.data.alertCount : 0;

	if (!side) return null;
	const label =
		alertCount > 0
			? `${t("openPane")} (${pinnedCount} pinned, ${alertCount} alert${alertCount === 1 ? "" : "s"})`
			: pinnedCount > 0
				? `${t("openPane")} (${pinnedCount})`
				: t("openPane");
	return (
		<>
			{session && conversation ? <PinnedAlertWatcher conversation={conversation} session={session} /> : null}
			<TitleBarItem id={genuiPlugin.id("open-pinned")}>
				<IconButton aria-label={label} onClick={() => side.open(PinnedCardsPane, undefined)} title={label}>
					<span className="anw-genui-tb-icon">
						{alertCount > 0 ? <BellRing size={15} /> : <Pin size={15} />}
						{alertCount > 0 ? (
							<span className="anw-genui-tb-dot is-alert">{alertCount}</span>
						) : pinnedCount > 0 ? (
							<span className="anw-genui-tb-dot">{pinnedCount}</span>
						) : null}
					</span>
				</IconButton>
			</TitleBarItem>
		</>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	entryRenderer(self, GenuiCardEntry, GenuiTranscriptEntry);

	composerPart(self, {
		slot: "controls",
		part: genuiPlugin.id("titlebar-pinned"),
		component: PinnedTitleBarButton,
	});

	self.contribute(SessionParts, [
		{ slot: "header", part: genuiPlugin.id("header-pinned"), component: PinnedHeaderButton },
		sidePart({
			token: PinnedCardsPane,
			title: messages.message("paneTitle"),
			icon: PinnedIcon,
			component: PinnedCardsPaneView,
		}),
	]);

	switchesPage(self, GenuiToolsKind, {
		makeRow: CheckRow,
		title: messages.message("title"),
		icon: ViewAgendaIcon,
		switches: GENUI_SWITCHES,
		note: messages.message("settingsNote"),
		hiddenLine: messages.message("settingsHidden"),
		labels: {
			guide: { label: messages.message("switchGuide") },
			draw: { label: messages.message("switchDraw") },
			update: { label: messages.message("switchUpdate") },
			pin: { label: messages.message("switchPin") },
			unpin: { label: messages.message("switchUnpin") },
			list: { label: messages.message("switchList") },
			read: { label: messages.message("switchRead") },
		},
	});
});
