// Card chrome toolbar, draft-mode pill, submitted summary bar, and alert banners for GenUI CardSurface.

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
import type { CardAlert } from "../../contract.ts";
import { formatAlertMessage } from "../openui/alert-expr.ts";

export type QueryControl = {
	readonly isLoading: boolean;
	readonly refresh: (() => void) | undefined;
};

export type CardChromeToolbarProps = {
	readonly title: string;
	readonly surface: "inline" | "pinned";
	readonly hasLiveQuery: boolean;
	readonly alert?: CardAlert | null;
	readonly alertFiring: boolean;
	readonly alertHasError: boolean;
	readonly onToggleAlertInfo: () => void;
	readonly draftAdded: boolean;
	readonly showDraftToggle: boolean;
	readonly draftMode: boolean;
	readonly onToggleDraftMode: () => void;
	readonly onMoveUp?: () => void;
	readonly onMoveDown?: () => void;
	readonly showRefresh: boolean;
	readonly queryControl: QueryControl;
	readonly pinned: boolean;
	readonly onPinClick: () => void;
	readonly showSource: boolean;
	readonly onToggleSource: () => void;
	readonly copied: boolean;
	readonly onCopySource: () => void;
	readonly foldedSubmitted: boolean;
	readonly collapsed: boolean;
	readonly onToggleCollapsed: () => void;
};

export function CardChromeToolbar(props: CardChromeToolbarProps) {
	const {
		title,
		surface,
		hasLiveQuery,
		alert,
		alertFiring,
		alertHasError,
		onToggleAlertInfo,
		draftAdded,
		showDraftToggle,
		draftMode,
		onToggleDraftMode,
		onMoveUp,
		onMoveDown,
		showRefresh,
		queryControl,
		pinned,
		onPinClick,
		showSource,
		onToggleSource,
		copied,
		onCopySource,
		foldedSubmitted,
		collapsed,
		onToggleCollapsed,
	} = props;

	return (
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
						onClick={onToggleAlertInfo}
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
				{showDraftToggle ? (
					<button
						className={`anw-genui-draft-pill ${draftMode ? "is-draft" : ""}`}
						onClick={onToggleDraftMode}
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
				{showRefresh && queryControl.refresh ? (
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
					onClick={onPinClick}
					title={pinned ? "Unpin from Pinned Cards pane" : "Pin to Pinned Cards pane"}
					type="button"
				>
					{pinned ? <PinOff size={13} /> : <Pin size={13} />}
				</button>
				<button
					className={`anw-genui-toolbar-btn ${showSource ? "is-active" : ""}`}
					onClick={onToggleSource}
					title={showSource ? "Show rendered card" : "View OpenUI Lang source"}
					type="button"
				>
					<Code2 size={13} />
				</button>
				{showSource ? (
					<button
						className="anw-genui-toolbar-btn"
						onClick={onCopySource}
						title="Copy OpenUI source"
						type="button"
					>
						{copied ? <Check size={13} /> : <Copy size={13} />}
					</button>
				) : !foldedSubmitted ? (
					<button
						className="anw-genui-toolbar-btn"
						onClick={onToggleCollapsed}
						title={collapsed ? "Expand card" : "Collapse card"}
						type="button"
					>
						{collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
					</button>
				) : null}
			</div>
		</div>
	);
}

export function CardSubmittedBar({ summary, onRevise }: { readonly summary: string; readonly onRevise: () => void }) {
	return (
		<div className="anw-genui-submitted-bar">
			<CheckCircle2 size={14} />
			<span className="anw-genui-submitted-text">{summary}</span>
			<button className="anw-genui-mini-btn" onClick={onRevise} type="button">
				Revise
			</button>
		</div>
	);
}

export function CardAlertPanels({
	alert,
	alertFiring,
	alertHasError,
	showAlertInfo,
	onClearAlert,
	onDismissAlert,
}: {
	readonly alert?: CardAlert | null;
	readonly alertFiring: boolean;
	readonly alertHasError: boolean;
	readonly showAlertInfo: boolean;
	readonly onClearAlert?: () => void;
	readonly onDismissAlert?: () => void;
}) {
	if (!alert) return null;
	return (
		<>
			{showAlertInfo || alertHasError ? (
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
							className="anw-genui-mini-btn is-danger"
							onClick={onClearAlert}
							title="Remove alert rule from this card"
							type="button"
						>
							<BellOff size={11} />
							<span>Remove alert</span>
						</button>
					) : null}
				</div>
			) : null}

			{alertFiring ? (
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
		</>
	);
}
