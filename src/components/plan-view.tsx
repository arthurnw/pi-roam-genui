// Interactive engineering plan / step tracker persisted to server state.

import { AlertCircle, CheckCircle2, Circle, CircleSlash, Loader2 } from "lucide-react";
import type { PlanProps, PlanStep } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";
import { FileLinkChip } from "./file-link-chip.tsx";

const NEXT_STATUS: Record<PlanStep["status"], PlanStep["status"]> = {
	pending: "active",
	active: "done",
	done: "pending",
	blocked: "active",
	skipped: "pending",
};

export function PlanView({ title, steps, interactive }: PlanProps) {
	const host = useGenuiHost();
	const safeSteps = Array.isArray(steps) ? steps : [];
	const stateKey = `__plan_${title ?? "default"}`;
	const overrides = (host.cardState[stateKey] as Record<string, PlanStep["status"]> | undefined) ?? {};
	const allowToggle = interactive !== false;

	const resolvedSteps = safeSteps.map((s) => ({
		...s,
		status: overrides[s.id] ?? s.status,
	}));

	const doneCount = resolvedSteps.filter((s) => s.status === "done").length;
	const pct = resolvedSteps.length > 0 ? Math.round((doneCount / resolvedSteps.length) * 100) : 0;

	const cycleStep = (step: PlanStep) => {
		if (!allowToggle) return;
		const nextStatus = NEXT_STATUS[step.status];
		host.mergeCardState({ [stateKey]: { ...overrides, [step.id]: nextStatus } });
	};

	return (
		<div className="anw-genui-panel anw-genui-plan">
			<div className="anw-genui-panel-header">
				<span className="anw-genui-panel-title">{title ?? "Plan"}</span>
				<span
					className={`anw-genui-pill ${doneCount === resolvedSteps.length && resolvedSteps.length > 0 ? "is-success" : "is-info"}`}
				>
					{doneCount} / {resolvedSteps.length} done ({pct}%)
				</span>
			</div>
			<div className="anw-genui-ratio-bar">
				<div className="anw-genui-ratio-seg is-pass" style={{ width: `${pct}%` }} />
			</div>
			<div className="anw-genui-list">
				{resolvedSteps.map((step, idx) => (
					<div className={`anw-genui-plan-row is-${step.status}`} key={step.id || idx}>
						<button
							className="anw-genui-plan-toggle"
							disabled={!allowToggle}
							onClick={() => cycleStep(step)}
							title={allowToggle ? "Click to cycle status" : step.status}
							type="button"
						>
							{step.status === "done" ? (
								<CheckCircle2 size={15} />
							) : step.status === "active" ? (
								<Loader2 className="anw-genui-spin" size={15} />
							) : step.status === "blocked" ? (
								<AlertCircle size={15} />
							) : step.status === "skipped" ? (
								<CircleSlash size={15} />
							) : (
								<Circle size={15} />
							)}
						</button>
						<div className="anw-genui-plan-body">
							<div className="anw-genui-plan-top">
								<span className="anw-genui-plan-title">{step.title}</span>
								<div className="anw-genui-row-right">
									{step.risk ? (
										<span className={`anw-genui-pill is-risk-${step.risk}`}>{step.risk} risk</span>
									) : null}
									<span className={`anw-genui-pill is-${step.status}`}>{step.status}</span>
								</div>
							</div>
							{step.note ? <div className="anw-genui-muted">{step.note}</div> : null}
							{step.files && step.files.length > 0 ? (
								<div className="anw-genui-file-chips">
									{step.files.map((f) => (
										<FileLinkChip file={f} key={f} />
									))}
								</div>
							) : null}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
