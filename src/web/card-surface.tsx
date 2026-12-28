// Shared direct-DOM OpenUI card surface used for both inline transcript entries
// and the dedicated Pinned Cards session pane.

import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { FileLinkingContext, FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { Check, Code2, Copy, Pin, PinOff, RefreshCw } from "lucide-react";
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
import { PinnedCardsPane } from "../../contract.web.ts";
import {
	type ActionEvent,
	BuiltinActionType,
	type OpenUIError,
	Renderer,
	ThemeProvider,
	useRendererQuery,
} from "../generated/openui-web.js";
import { genuiLibrary } from "../openui/library.tsx";
import type { StoredCard } from "../store.ts";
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

function formatFormReply(baseMessage: string, formState?: Record<string, unknown>): string {
	if (!formState || Object.keys(formState).length === 0) return baseMessage;
	const lines: string[] = [];
	for (const [key, raw] of Object.entries(formState)) {
		if (key.startsWith("__")) continue;
		const cleanKey = key.startsWith("$") ? key.slice(1) : key;
		if (raw && typeof raw === "object" && "value" in raw) {
			const val = (raw as { value: unknown }).value;
			if (val !== undefined && val !== "" && val !== null) {
				lines.push(`${cleanKey}: ${typeof val === "object" ? JSON.stringify(val) : String(val)}`);
			}
		} else if (raw !== undefined && raw !== "" && raw !== null) {
			lines.push(`${cleanKey}: ${typeof raw === "object" ? JSON.stringify(raw) : String(raw)}`);
		}
	}
	if (lines.length === 0) return baseMessage;
	return `${baseMessage}\n\n${lines.join("\n")}`;
}

function safeWebUrl(raw: unknown): string | undefined {
	if (typeof raw !== "string") return undefined;
	try {
		const url = new URL(raw);
		return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
	} catch {
		return undefined;
	}
}

function QueryRefreshButton() {
	const query = useRendererQuery();
	if (!query.refresh) return null;
	return (
		<button
			className="anw-genui-toolbar-btn"
			disabled={query.isLoading}
			onClick={() => query.refresh?.()}
			title="Refresh live data"
			type="button"
		>
			<RefreshCw className={query.isLoading ? "anw-genui-spin" : ""} size={13} />
		</button>
	);
}

export type CardSurfaceProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly cardId: string;
	readonly title: string;
	readonly source: string;
	readonly revision: number;
	readonly pinned: boolean;
	readonly serverState: Record<string, unknown>;
	readonly surface: "inline" | "pinned";
	readonly onPersistState: (patch: Record<string, unknown>) => void;
	readonly onTogglePin: (nextPinned: boolean) => void;
};

function CardSurfaceInner(props: CardSurfaceProps) {
	const {
		session,
		conversation,
		cardId,
		title,
		source,
		revision,
		pinned,
		serverState,
		surface,
		onPersistState,
		onTogglePin,
	} = props;

	const { overlap } = useAction();
	const mode = useSyncExternalStore<"light" | "dark">(subscribeColorScheme, currentColorScheme, () => "light");
	const side = useSessionSide();
	const fileLinking = useContext(FileLinkingContext);
	const { toolProvider, readFileText } = useLiveHostTools(session, conversation);
	const convHold = useHeld(AgentConversation, { session, conversation }, NO_MEMBERS);

	const [showSource, setShowSource] = useState(false);
	const [copied, setCopied] = useState(false);
	const [renderErrors, setRenderErrors] = useState<OpenUIError[]>([]);
	const [localState, setLocalState] = useState<Record<string, unknown>>(serverState);

	// Keep local state in sync when server pushes a newer revision.
	useEffect(() => {
		if (revision >= 0) setLocalState(serverState);
	}, [serverState, revision]);

	const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pendingPatchRef = useRef<Record<string, unknown>>({});

	const schedulePersist = useCallback(
		(patch: Record<string, unknown>) => {
			setLocalState((prev) => ({ ...prev, ...patch }));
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
		},
		[],
	);

	const openFile = useCallback(
		(filePath: string, line?: number, origin?: Element) => {
			fileLinking?.open(filePath, line, origin);
		},
		[fileLinking],
	);

	const canOpenFile = useCallback((filePath: string) => fileLinking?.named(filePath) === true, [fileLinking]);

	const openChanges = useCallback(() => {
		side?.open(ChangesPaneToken, conversation);
	}, [side, conversation]);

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
			await overlap((ctx) => send.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx));
		},
		[convHold, overlap],
	);

	const handleAction = useCallback(
		(event: ActionEvent) => {
			const type = String(event.type);
			if (type === "OpenFile") {
				const p = typeof event.params?.path === "string" ? event.params.path : "";
				const line = typeof event.params?.line === "number" ? event.params.line : undefined;
				if (p) openFile(p, line);
				return;
			}
			if (type === "OpenChanges") {
				openChanges();
				return;
			}
			if (type === "Copy") {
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
				const text = formatFormReply(base, formValues);
				void sendToAgent(text);
			}
		},
		[openFile, openChanges, copyText, sendToAgent],
	);

	const handleStateUpdate = useCallback(
		(nextState: Record<string, unknown>) => {
			schedulePersist(nextState);
		},
		[schedulePersist],
	);

	const hostValue = useMemo<GenuiHostContextValue>(
		() => ({
			session,
			conversation,
			cardId,
			cardState: localState,
			mergeCardState: schedulePersist,
			openFile,
			canOpenFile,
			openChanges,
			readFileText,
			sendToAgent,
			copyText,
		}),
		[
			session,
			conversation,
			cardId,
			localState,
			schedulePersist,
			openFile,
			canOpenFile,
			openChanges,
			readFileText,
			sendToAgent,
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
			setTimeout(() => setCopied(false), 1500);
		}
	};

	const hasLiveQuery = /\bQuery\s*\(/.test(source);

	return (
		<GenuiHostContext.Provider value={hostValue}>
			<div className={`anw-genui-card is-${surface}`} data-genui-card={cardId}>
				<div className="anw-genui-card-chrome">
					<div className="anw-genui-card-meta">
						{title ? <span className="anw-genui-card-label">{title}</span> : null}
						{hasLiveQuery ? (
							<span className="anw-genui-live-dot" title="Live host data connected">
								LIVE
							</span>
						) : null}
					</div>
					<div className="anw-genui-card-tools">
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
							onClick={() => setShowSource((v) => !v)}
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
						) : null}
					</div>
				</div>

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
									key={`${cardId}:${revision}`}
									library={genuiLibrary}
									onAction={handleAction}
									onError={setRenderErrors}
									onStateUpdate={handleStateUpdate}
									response={source}
									toolProvider={toolProvider}
								>
									<div className="anw-genui-query-bar">
										<QueryRefreshButton />
									</div>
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

export type { StoredCard };
