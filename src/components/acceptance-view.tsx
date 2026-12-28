// Proof-of-done acceptance checklist with statuses, notes, and clickable evidence links.

import { AlertCircle, CheckCircle2, Circle, XCircle } from "lucide-react";
import type { AcceptanceProps } from "../openui/dev-specs.ts";
import { FileLinkChip } from "./file-link-chip.tsx";

export function AcceptanceView({ title, criteria }: AcceptanceProps) {
	const items = Array.isArray(criteria) ? criteria : [];
	const passed = items.filter((c) => c.status === "pass").length;
	const failed = items.filter((c) => c.status === "fail" || c.status === "blocked").length;

	return (
		<div className="anw-genui-panel anw-genui-acceptance">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<span className="anw-genui-panel-title">{title ?? "Acceptance Criteria"}</span>
				</div>
				<span
					className={`anw-genui-pill ${failed > 0 ? "is-danger" : passed === items.length ? "is-success" : "is-info"}`}
				>
					{passed} / {items.length} verified
				</span>
			</div>
			<div className="anw-genui-list">
				{items.map((item) => (
					<div
						className={`anw-genui-accept-row is-${item.status}`}
						key={`${item.label}:${item.file ?? ""}:${item.line ?? ""}`}
					>
						<span className="anw-genui-status-icon">
							{item.status === "pass" ? (
								<CheckCircle2 size={15} />
							) : item.status === "fail" ? (
								<XCircle size={15} />
							) : item.status === "blocked" ? (
								<AlertCircle size={15} />
							) : (
								<Circle size={15} />
							)}
						</span>
						<div className="anw-genui-accept-body">
							<div className="anw-genui-accept-top">
								<span className="anw-genui-accept-label">{item.label}</span>
								<span className={`anw-genui-pill is-${item.status}`}>{item.status}</span>
							</div>
							{item.note ? <div className="anw-genui-muted">{item.note}</div> : null}
							{item.evidence || item.file ? (
								<div className="anw-genui-accept-evidence">
									{item.file ? <FileLinkChip file={item.file} line={item.line} /> : null}
									{item.evidence ? <span className="anw-genui-evidence-text">{item.evidence}</span> : null}
								</div>
							) : null}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
