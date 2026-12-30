// Shared direct-DOM OpenUI card surface used for both inline transcript entries
// and the dedicated Pinned Cards session pane.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	Component,
	type ErrorInfo,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import type { CardAlert } from "../../contract.ts";
import { PinnedCardsPane } from "../../contract.web.ts";
import { type OpenUIError, Renderer, ThemeProvider, useRendererQuery } from "../generated/openui-web.js";
import { genuiLibrary } from "../openui/library.tsx";
import { extractQueryStatements } from "../openui/query-extract.ts";
import { CardAlertPanels, CardChromeToolbar, CardSubmittedBar, type QueryControl } from "./card-toolbar.tsx";
import { GenuiHostContext } from "./host-context.tsx";
import { computeLiveToolNeeds, useLiveHostTools } from "./live-tools.ts";
import { currentColorScheme, GENUI_DARK_THEME, GENUI_LIGHT_THEME, subscribeColorScheme } from "./theme.ts";
import { useCardHost } from "./use-card-host.ts";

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

	const mode = useSyncExternalStore<"light" | "dark">(subscribeColorScheme, currentColorScheme, () => "light");
	const side = useSessionSide();
	const queries = useMemo(() => extractQueryStatements(source), [source]);
	const liveToolNeeds = useMemo(() => computeLiveToolNeeds([source], { includeComponentReads: true }), [source]);
	const liveTools = useLiveHostTools(session, conversation, liveToolNeeds);

	const [showSource, setShowSource] = useState(false);
	const [showAlertInfo, setShowAlertInfo] = useState(false);
	const [collapsed, setCollapsed] = useState(false);
	const [revising, setRevising] = useState(false);
	const [copied, setCopied] = useState(false);
	const [renderErrors, setRenderErrors] = useState<OpenUIError[]>([]);
	const [queryControl, setQueryControl] = useState<QueryControl>({ isLoading: false, refresh: undefined });
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const handleSubmitted = useCallback(() => setRevising(false), []);
	const {
		hostValue,
		localState,
		hydrateEpoch,
		schedulePersist,
		handleAction,
		copyText,
		composerAvailable,
		draftMode,
		setDraftMode,
		draftAdded,
	} = useCardHost({
		session,
		conversation,
		cardId,
		source,
		serverState,
		onPersistState,
		onSubmitted: handleSubmitted,
		liveTools,
	});

	const hasAssistantReply = useMemo(() => /@ToAssistant\s*\(/.test(source), [source]);

	useEffect(
		() => () => {
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
		},
		[],
	);

	const handlePinClick = () => {
		const nextPinned = !pinned;
		onTogglePin(nextPinned);
		if (nextPinned && surface === "inline") {
			side?.open(PinnedCardsPane, undefined);
		}
	};

	const handleCopySource = () => {
		void copyText(source).then((ok) => {
			if (!ok) return;
			setCopied(true);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => {
				copyTimerRef.current = null;
				setCopied(false);
			}, 1500);
		});
	};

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
				<CardChromeToolbar
					alert={alert}
					alertFiring={alertFiring}
					alertHasError={alertHasError}
					collapsed={collapsed}
					copied={copied}
					draftAdded={draftAdded}
					draftMode={draftMode}
					foldedSubmitted={foldedSubmitted}
					hasLiveQuery={queries.length > 0}
					onCopySource={handleCopySource}
					onMoveDown={onMoveDown}
					onMoveUp={onMoveUp}
					onPinClick={handlePinClick}
					onToggleAlertInfo={() => setShowAlertInfo((v) => !v)}
					onToggleCollapsed={() => setCollapsed((v) => !v)}
					onToggleDraftMode={() => setDraftMode((v) => !v)}
					onToggleSource={() => {
						setCollapsed(false);
						setShowSource((v) => !v);
					}}
					pinned={pinned}
					queryControl={queryControl}
					showDraftToggle={hasAssistantReply && composerAvailable && !showSource && !collapsed && !foldedSubmitted}
					showRefresh={!showSource && !collapsed && !foldedSubmitted}
					showSource={showSource}
					surface={surface}
					title={title}
				/>

				{foldedSubmitted && submitted ? (
					<CardSubmittedBar onRevise={() => setRevising(true)} summary={submitted.summary} />
				) : null}

				{!collapsed && !foldedSubmitted ? (
					<>
						<CardAlertPanels
							alert={alert}
							alertFiring={alertFiring}
							alertHasError={alertHasError}
							onClearAlert={
								onClearAlert
									? () => {
											setShowAlertInfo(false);
											onClearAlert();
										}
									: undefined
							}
							onDismissAlert={onDismissAlert}
							showAlertInfo={showAlertInfo}
						/>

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
											toolProvider={liveTools.toolProvider}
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
