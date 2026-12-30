// Shared direct-DOM OpenUI card surface used for both inline transcript entries
// and the dedicated Pinned Cards session pane.

import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { navigate, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { FileLinkingContext, FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import {
	AlertTriangle,
	ArrowDown,
	ArrowUp,
	Bell,
	BellOff,
	BellRing,
	Check,
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	Code2,
	Copy,
	Pencil,
	Pin,
	PinOff,
	RefreshCw,
	Send,
} from "lucide-react";
import {
	Component,
	type ErrorInfo,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import type { CardAlert } from "../../contract.ts";
import { PinnedCardsPane } from "../../contract.web.ts";
import {
	type ActionEvent,
	BuiltinActionType,
	type OpenUIError,
	Renderer,
	ThemeProvider,
	useRendererQuery,
} from "../generated/openui-web.js";
import { formatAlertMessage } from "../openui/alert-expr.ts";
import { GENUI_ACTION_NAMES } from "../openui/dev-specs.ts";
import { genuiLibrary } from "../openui/library.tsx";
import { extractQueryStatements } from "../openui/query-extract.ts";
import { escapeLeadingSlash, extractFieldLabels, formatFormReply, safeWebUrl, statesEqual } from "./card-helpers.ts";
import { hasComposerDraft, insertComposerDraft, subscribeComposerDraft } from "./composer-bridge.ts";
import { GenuiHostContext, type GenuiHostContextValue } from "./host-context.tsx";
import { useLiveHostTools } from "./live-tools.ts";
import { currentColorScheme, GENUI_DARK_THEME, GENUI_LIGHT_THEME, subscribeColorScheme } from "./theme.ts";

const NO_MEMBERS = [] as const;

class CardErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
	state = { error: null as string | null };

	static getDerivedStateFromError(err: Error) {
		return { error: err.message || String(err) };
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		console.warn("[anw.genui] Card render error:", error, info);
	}

	render() {
		if (this.state.error) {
			return <div className="anw-genui-error">Card failed to render: {this.state.error}</div>;
		}
		return this.props.children;
	}
}

type QueryControl = {
	readonly isLoading: boolean;
	readonly refresh: (() => void) | undefined;
};

/** Bridges OpenUI's useRendererQuery() state up to the card chrome toolbar so Refresh sits in normal flex layout. */
function QueryControlBridge({ onChange }: { readonly onChange: (control: QueryControl) => void }) {
	const query = useRendererQuery();
	const isLoading = query.isLoading;
	const refresh = query.refresh;
	useEffect(() => {
		onChange({ isLoading, refresh });
	}, [isLoading, refresh, onChange]);
	return null;
}

export type CardSurfaceProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly cardId: string;
	readonly title: string;
	readonly source: string;
	readonly revision: number;
	readonly pinned: boolean;
	readonly alert?: CardAlert | null;
	readonly serverState: Record<string, unknown>;
	readonly surface: "inline" | "pinned";
	readonly onPersistState: (patch: Record<string, unknown>) => void;
	readonly onTogglePin: (nextPinned: boolean) => void;
	readonly onDismissAlert?: () => void;
	readonly onClearAlert?: () => void;
	readonly onMoveUp?: () => void;
	readonly onMoveDown?: () => void;
};

function CardSurfaceInner(props: CardSurfaceProps) {
	const {
		session,
		conversation,
		cardId,
		title,
		source,
		pinned,
		alert,
		serverState,
		surface,
		onPersistState,
		onTogglePin,
		onDismissAlert,
		onClearAlert,
		onMoveUp,
		onMoveDown,
	} = props;

	const { overlap } = useAction();
	const mode = useSyncExternalStore<"light" | "dark">(subscribeColorScheme, currentColorScheme, () => "light");
	const side = useSessionSide();
	const fileLinking = useContext(FileLinkingContext);
	const queries = useMemo(() => extractQueryStatements(source), [source]);
	const liveToolNeeds = useMemo(
		() => ({
			needVcs: queries.some((q) => q.tool === "git") || /\bDiff\s*\(/.test(source),
			needFiles: queries.some((q) => q.tool === "file") || /\b(?:CodeTour|LocalMedia)\s*\(/.test(source),
			needSession: queries.some((q) => q.tool === "session"),
			needTerminal: queries.some((q) => q.tool === "terminal"),
		}),
		[queries, source],
	);
	const { toolProvider, readFileText, readFileDownloadUrl, readVcsPatch } = useLiveHostTools(
		session,
		conversation,
		liveToolNeeds,
	);
	const convHold = useHeld(AgentConversation, { session, conversation }, NO_MEMBERS);

	const [showSource, setShowSource] = useState(false);
	const [showAlertInfo, setShowAlertInfo] = useState(false);
	const [collapsed, setCollapsed] = useState(false);
	const [revising, setRevising] = useState(false);
	const [copied, setCopied] = useState(false);
	const [draftMode, setDraftMode] = useState(false);
	const [draftAdded, setDraftAdded] = useState(false);
	const [renderErrors, setRenderErrors] = useState<OpenUIError[]>([]);
	const [queryControl, setQueryControl] = useState<QueryControl>({ isLoading: false, refresh: undefined });
	const [localState, setLocalState] = useState<Record<string, unknown>>(serverState);
	const [hydrateEpoch, setHydrateEpoch] = useState(0);

	const composerAvailable = useSyncExternalStore(
		subscribeComposerDraft,
		() => hasComposerDraft(session, conversation),
		() => false,
	);
	const fieldLabels = useMemo(() => extractFieldLabels(source), [source]);
	const hasAssistantReply = useMemo(() => /@ToAssistant\s*\(/.test(source), [source]);

	const localStateRef = useRef<Record<string, unknown>>(serverState);
	const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pendingPatchRef = useRef<Record<string, unknown>>({});

	// Only hydrate (and remount Renderer) when serverState actually differs from our current local state
	// (e.g., initial load from SQLite, agent `update({ state })`, or an edit from another device/tab).
	// Self-echoed saves from schedulePersist match localStateRef and never cause remount flicker.
	useEffect(() => {
		if (debounceRef.current !== null) return;
		if (statesEqual(serverState, localStateRef.current)) return;
		localStateRef.current = serverState;
		setLocalState(serverState);
		setHydrateEpoch((n) => n + 1);
	}, [serverState]);

	const schedulePersist = useCallback(
		(patch: Record<string, unknown>) => {
			const next = { ...localStateRef.current, ...patch };
			if (statesEqual(next, localStateRef.current)) return;
			localStateRef.current = next;
			setLocalState(next);
			pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
			if (debounceRef.current) clearTimeout(debounceRef.current);
			debounceRef.current = setTimeout(() => {
				const toSend = pendingPatchRef.current;
				pendingPatchRef.current = {};
				debounceRef.current = null;
				if (Object.keys(toSend).length > 0) {
					onPersistState(toSend);
				}
			}, 250);
		},
		[onPersistState],
	);

	useEffect(
		() => () => {
			if (debounceRef.current) clearTimeout(debounceRef.current);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
		},
		[],
	);

	const openFile = useCallback(
		(filePath: string, line?: number, origin?: Element) => {
			fileLinking?.open(filePath, line, origin);
		},
		[fileLinking],
	);

	const openChanges = useCallback(() => {
		side?.open(ChangesPaneToken, conversation);
	}, [side, conversation]);

	const openTerminal = useCallback(
		(terminalId?: string) => {
			side?.open(TerminalsPane, terminalId as TerminalId | undefined);
		},
		[side],
	);

	const openSession = useCallback((sessionId: string) => {
		navigate(`/at/w/${encodeURIComponent(sessionId)}`);
	}, []);

	const copyText = useCallback(async (text: string): Promise<boolean> => {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			return false;
		}
	}, []);

	const sendToAgent = useCallback(
		async (text: string) => {
			if (convHold.kind !== "ready" || !convHold.held.can.send) return;
			const send = convHold.held.can.send;
			const safeText = escapeLeadingSlash(text);
			await overlap((ctx) => send.submit({ parts: [safeText], whenBusy: "steer", requestId: uuidv7() }, ctx));
		},
		[convHold, overlap],
	);

	const addToDraft = useCallback(
		(text: string): boolean => {
			const safeText = escapeLeadingSlash(text);
			const ok = insertComposerDraft(session, conversation, safeText);
			if (ok) {
				setDraftAdded(true);
				if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
				draftTimerRef.current = setTimeout(() => {
					draftTimerRef.current = null;
					setDraftAdded(false);
				}, 1800);
			}
			return ok;
		},
		[session, conversation],
	);

	const markSubmitted = useCallback(
		(summary: string) => {
			setRevising(false);
			schedulePersist({ __submitted: { summary, at: new Date().toISOString() } });
		},
		[schedulePersist],
	);

	const handleAction = useCallback(
		(event: ActionEvent) => {
			const type = String(event.type);
			if (type === GENUI_ACTION_NAMES.openFile) {
				const p = typeof event.params?.path === "string" ? event.params.path : "";
				const line = typeof event.params?.line === "number" ? event.params.line : undefined;
				if (p) openFile(p, line);
				return;
			}
			if (type === GENUI_ACTION_NAMES.openChanges) {
				openChanges();
				return;
			}
			if (type === GENUI_ACTION_NAMES.copy) {
				const text = typeof event.params?.text === "string" ? event.params.text : "";
				if (text) void copyText(text);
				return;
			}
			if (type === BuiltinActionType.OpenUrl) {
				const url = safeWebUrl(event.params?.url);
				if (url) window.open(url, "_blank", "noopener,noreferrer");
				return;
			}
			if (type === BuiltinActionType.ContinueConversation) {
				const base = event.humanFriendlyMessage || "Submitted form";
				const formValues =
					event.formName && event.formState && typeof event.formState === "object"
						? (event.formState as Record<string, unknown>)
						: undefined;
				const text = formatFormReply(base, formValues, fieldLabels);
				if (draftMode && addToDraft(text)) {
					return;
				}
				void sendToAgent(text).then(() => {
					if (event.formName) {
						markSubmitted(base);
					}
				});
			}
		},
		[openFile, openChanges, copyText, sendToAgent, addToDraft, draftMode, fieldLabels, markSubmitted],
	);

	const hostValue = useMemo<GenuiHostContextValue>(
		() => ({
			session,
			conversation,
			cardId,
			cardState: localState,
			mergeCardState: schedulePersist,
			openFile,
			openChanges,
			openTerminal,
			openSession,
			readFileText,
			readFileDownloadUrl,
			readVcsPatch,
			sendToAgent,
			addToDraft: composerAvailable ? addToDraft : undefined,
			markSubmitted,
			copyText,
		}),
		[
			session,
			conversation,
			cardId,
			localState,
			schedulePersist,
			openFile,
			openChanges,
			openTerminal,
			openSession,
			readFileText,
			readFileDownloadUrl,
			readVcsPatch,
			sendToAgent,
			composerAvailable,
			addToDraft,
			markSubmitted,
			copyText,
		],
	);

	const handlePinClick = () => {
		const nextPinned = !pinned;
		onTogglePin(nextPinned);
		if (nextPinned && surface === "inline") {
			side?.open(PinnedCardsPane, undefined);
		}
	};

	const handleCopySource = async () => {
		const ok = await copyText(source);
		if (ok) {
			setCopied(true);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => {
				copyTimerRef.current = null;
				setCopied(false);
			}, 1500);
		}
	};

	const hasLiveQuery = queries.length > 0;
	const alertFiring = Boolean(alert?.active && !alert.acked);
	const alertHasError = Boolean(alert?.lastError);
	const submitted =
		localState.__submitted &&
		typeof localState.__submitted === "object" &&
		typeof (localState.__submitted as { summary?: unknown }).summary === "string"
			? (localState.__submitted as { summary: string; at?: string })
			: null;
	const foldedSubmitted = surface === "inline" && submitted !== null && !revising && !showSource;

	return (
		<GenuiHostContext.Provider value={hostValue}>
			<div
				className={`anw-genui-card is-${surface} ${alertFiring ? "has-alert" : ""} ${collapsed || foldedSubmitted ? "is-folded" : ""}`}
				data-genui-card={cardId}
			>
				<div className="anw-genui-card-chrome">
					<div className="anw-genui-card-meta">
						{title ? <span className="anw-genui-card-label">{title}</span> : null}
						{hasLiveQuery ? (
							<span className="anw-genui-live-dot" title="Live host data connected">
								LIVE
							</span>
						) : null}
						{alert && !alertFiring ? (
							<button
								className={`anw-genui-armed-pill ${alertHasError ? "is-error" : ""}`}
								onClick={() => setShowAlertInfo((v) => !v)}
								title={alertHasError ? `Alert check error: ${alert.lastError}` : `Alert rule: ${alert.when}`}
								type="button"
							>
								{alertHasError ? <AlertTriangle size={10} /> : <Bell size={10} />}
								<span>{alertHasError ? "Alert error" : alert.active ? "Dismissed" : "Watching"}</span>
							</button>
						) : null}
					</div>
					<div className="anw-genui-card-tools">
						{draftAdded ? (
							<output className="anw-genui-draft-notice">
								<Check size={11} />
								<span>Added to draft</span>
							</output>
						) : null}
						{hasAssistantReply && composerAvailable && !showSource && !collapsed && !foldedSubmitted ? (
							<button
								className={`anw-genui-draft-pill ${draftMode ? "is-draft" : ""}`}
								onClick={() => setDraftMode((v) => !v)}
								title={
									draftMode
										? "Submit actions will insert into your composer draft instead of sending immediately"
										: "Switch to Add to draft mode so you can edit before sending"
								}
								type="button"
							>
								{draftMode ? <Pencil size={11} /> : <Send size={11} />}
								<span>{draftMode ? "Draft" : "Send"}</span>
							</button>
						) : null}
						{surface === "pinned" && (onMoveUp || onMoveDown) ? (
							<>
								<button
									className="anw-genui-toolbar-btn"
									disabled={!onMoveUp}
									onClick={onMoveUp}
									title="Move card up"
									type="button"
								>
									<ArrowUp size={13} />
								</button>
								<button
									className="anw-genui-toolbar-btn"
									disabled={!onMoveDown}
									onClick={onMoveDown}
									title="Move card down"
									type="button"
								>
									<ArrowDown size={13} />
								</button>
							</>
						) : null}
						{!showSource && !collapsed && !foldedSubmitted && queryControl.refresh ? (
							<button
								className="anw-genui-toolbar-btn"
								disabled={queryControl.isLoading}
								onClick={() => queryControl.refresh?.()}
								title="Refresh live data"
								type="button"
							>
								<RefreshCw className={queryControl.isLoading ? "anw-genui-spin" : ""} size={13} />
							</button>
						) : null}
						<button
							className={`anw-genui-toolbar-btn ${pinned ? "is-pinned" : ""}`}
							onClick={handlePinClick}
							title={pinned ? "Unpin from Pinned Cards pane" : "Pin to Pinned Cards pane"}
							type="button"
						>
							{pinned ? <PinOff size={13} /> : <Pin size={13} />}
						</button>
						<button
							className={`anw-genui-toolbar-btn ${showSource ? "is-active" : ""}`}
							onClick={() => {
								setCollapsed(false);
								setShowSource((v) => !v);
							}}
							title={showSource ? "Show rendered card" : "View OpenUI Lang source"}
							type="button"
						>
							<Code2 size={13} />
						</button>
						{showSource ? (
							<button
								className="anw-genui-toolbar-btn"
								onClick={() => void handleCopySource()}
								title="Copy OpenUI source"
								type="button"
							>
								{copied ? <Check size={13} /> : <Copy size={13} />}
							</button>
						) : !foldedSubmitted ? (
							<button
								className="anw-genui-toolbar-btn"
								onClick={() => setCollapsed((v) => !v)}
								title={collapsed ? "Expand card" : "Collapse card"}
								type="button"
							>
								{collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
							</button>
						) : null}
					</div>
				</div>

				{foldedSubmitted && submitted ? (
					<div className="anw-genui-submitted-bar">
						<CheckCircle2 size={14} />
						<span className="anw-genui-submitted-text">{submitted.summary}</span>
						<button className="anw-genui-mini-btn" onClick={() => setRevising(true)} type="button">
							Revise
						</button>
					</div>
				) : null}

				{!collapsed && !foldedSubmitted ? (
					<>
						{alert && (showAlertInfo || alertHasError) ? (
							<div className={`anw-genui-alert-info ${alertHasError ? "is-error" : ""}`}>
								<div className="anw-genui-alert-info-body">
									<div className="anw-genui-alert-info-rule">
										<span className="anw-genui-muted">Rule:</span> <code>{alert.when}</code>{" "}
										<span className="anw-genui-muted">(every {alert.intervalSec}s)</span>
									</div>
									{alert.lastError ? (
										<div className="anw-genui-alert-info-err">Check failed: {alert.lastError}</div>
									) : null}
								</div>
								{onClearAlert ? (
									<button
										className="anw-genui-mini-btn"
										onClick={() => {
											setShowAlertInfo(false);
											onClearAlert();
										}}
										title="Remove alert rule from this card"
										type="button"
									>
										<BellOff size={11} />
										<span>Remove alert</span>
									</button>
								) : null}
							</div>
						) : null}

						{alertFiring && alert ? (
							<div className="anw-genui-alert-banner" role="alert">
								<BellRing size={14} />
								<div className="anw-genui-alert-text">
									<strong>{formatAlertMessage(alert)}</strong>
									{alert.firedAt ? (
										<span className="anw-genui-alert-time">
											{" "}
											·{" "}
											{new Date(alert.firedAt).toLocaleTimeString([], {
												hour: "2-digit",
												minute: "2-digit",
											})}
										</span>
									) : null}
								</div>
								{onDismissAlert ? (
									<button className="anw-genui-alert-dismiss" onClick={onDismissAlert} type="button">
										Dismiss
									</button>
								) : null}
							</div>
						) : null}

						{showSource ? (
							<pre className="anw-genui-source-view">
								<code>{source}</code>
							</pre>
						) : (
							<CardErrorBoundary>
								<ThemeProvider darkTheme={GENUI_DARK_THEME} lightTheme={GENUI_LIGHT_THEME} mode={mode}>
									<div className="anw-genui-renderer-body">
										<Renderer
											initialState={localState}
											key={`${cardId}:${hydrateEpoch}`}
											library={genuiLibrary}
											onAction={handleAction}
											onError={setRenderErrors}
											onStateUpdate={schedulePersist}
											response={source}
											toolProvider={toolProvider}
										>
											<QueryControlBridge onChange={setQueryControl} />
											<Renderer.Content />
										</Renderer>
									</div>
								</ThemeProvider>
							</CardErrorBoundary>
						)}

						{renderErrors.length > 0 && !showSource ? (
							<div className="anw-genui-error-list">
								{renderErrors.slice(0, 3).map((e) => (
									<div className="anw-genui-error" key={`${e.code}:${e.message}`}>
										{e.message}
									</div>
								))}
							</div>
						) : null}
					</>
				) : null}
			</div>
		</GenuiHostContext.Provider>
	);
}

export function CardSurface(props: CardSurfaceProps) {
	return (
		<FileLinks session={props.session}>
			<CardSurfaceInner {...props} />
		</FileLinks>
	);
}
