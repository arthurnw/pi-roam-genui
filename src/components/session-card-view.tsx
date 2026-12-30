// Live sibling-session status card.
// Reads server-side Workspace metadata (`useWorkspace`) without waking idle session workers,
// and gracefully falls back to static props in standalone/test renders.

import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { ExternalLink, Layers } from "lucide-react";
import { Component, type ReactNode } from "react";
import type { SessionCardProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

const WORKSPACE_FIELDS = ["info", "activity"] as const;

type LiveSessionData = {
	readonly name?: string;
	readonly status: "idle" | "busy" | "failed" | "stopped";
	readonly reason?: string;
	readonly busyCount: number;
	readonly answeredAt?: number;
};

class WorkspaceHookBoundary extends Component<
	{ readonly fallback: ReactNode; readonly children: ReactNode },
	{ hasError: boolean }
> {
	state = { hasError: false };
	static getDerivedStateFromError() {
		return { hasError: true };
	}
	render() {
		return this.state.hasError ? this.props.fallback : this.props.children;
	}
}

function formatRelativeTime(epochMs?: number): string | null {
	if (!epochMs || epochMs <= 0) return null;
	const diffSec = Math.max(0, Math.floor((Date.now() - epochMs) / 1000));
	if (diffSec < 60) return `${diffSec}s ago`;
	const diffMin = Math.floor(diffSec / 60);
	if (diffMin < 60) return `${diffMin}m ago`;
	const diffHr = Math.floor(diffMin / 60);
	if (diffHr < 24) return `${diffHr}h ago`;
	return `${Math.floor(diffHr / 24)}d ago`;
}

function SessionCardInner({ props, live }: { readonly props: SessionCardProps; readonly live?: LiveSessionData }) {
	const host = useGenuiHost();
	const displayTitle = props.title || live?.name || props.sessionId;
	const status = live?.status ?? props.status ?? "idle";
	const statusClass =
		status === "busy" ? "is-active" : status === "failed" ? "is-fail" : status === "stopped" ? "is-warn" : "is-pass";
	const relTime = formatRelativeTime(live?.answeredAt);

	return (
		<div className="anw-genui-panel anw-genui-session-card">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<Layers size={13} />
					<span className="anw-genui-panel-title">{displayTitle}</span>
					<span className={`anw-genui-pill ${statusClass}`}>{status}</span>
					{live && live.busyCount > 0 ? (
						<span className="anw-genui-pill is-neutral">{live.busyCount} active</span>
					) : null}
				</div>
				{host.openSession ? (
					<Button
						density="compact"
						hierarchy="secondary"
						iconEnd={<ExternalLink size={12} />}
						onClick={() => host.openSession?.(props.sessionId)}
						type="button"
					>
						Open
					</Button>
				) : null}
			</div>

			<div className="anw-genui-session-card-body">
				{props.note ? <div className="anw-genui-session-card-note">{props.note}</div> : null}
				{live?.reason ? <div className="anw-genui-error">{live.reason}</div> : null}
				<div className="anw-genui-session-card-meta">
					{props.model ? <span className="anw-genui-mono-chip">{props.model}</span> : null}
					{props.folder ? <span className="anw-genui-mono-chip">{props.folder}</span> : null}
					{relTime ? <span className="anw-genui-muted">Updated {relTime}</span> : null}
				</div>
			</div>
		</div>
	);
}

function LiveSessionCard({ props }: { readonly props: SessionCardProps }) {
	const hold = useWorkspace(props.sessionId as SessionId, WORKSPACE_FIELDS);
	let live: LiveSessionData | undefined;
	if (hold.kind === "ready") {
		const summary = (hold.held.data.activity?.summary ?? null) as SessionSummary | null;
		live = {
			name: hold.held.data.info?.name || undefined,
			status: summary?.run ?? props.status ?? "idle",
			reason: summary?.reason,
			busyCount: summary?.busy ?? 0,
			answeredAt: summary?.answeredAt,
		};
	}
	return <SessionCardInner live={live} props={props} />;
}

export function SessionCardView(props: SessionCardProps) {
	return (
		<WorkspaceHookBoundary fallback={<SessionCardInner props={props} />}>
			<LiveSessionCard props={props} />
		</WorkspaceHookBoundary>
	);
}
