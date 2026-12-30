// Interactive weighted decision matrix with live server-persisted weight sliders.

import { Button } from "@earendil-works/elanor-react";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { DecisionProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

export function DecisionView({ title, criteria, options, submitLabel }: DecisionProps) {
	const host = useGenuiHost();
	const safeCriteria = Array.isArray(criteria) ? criteria : [];
	const safeOptions = Array.isArray(options) ? options : [];
	const stateKey = `__decision_${title ?? "default"}`;
	const persistedWeights = (host.cardState[stateKey] as Record<string, number> | undefined) ?? undefined;

	const defaultWeights = useMemo(() => {
		const map: Record<string, number> = {};
		for (const c of safeCriteria) map[c.key] = typeof c.weight === "number" ? c.weight : 5;
		return map;
	}, [safeCriteria]);

	const [weights, setWeights] = useState<Record<string, number>>(() => ({
		...defaultWeights,
		...persistedWeights,
	}));
	const [sendingId, setSendingId] = useState<string | null>(null);

	useEffect(() => {
		if (persistedWeights) {
			setWeights((prev) => ({ ...prev, ...persistedWeights }));
		}
	}, [persistedWeights]);

	const totalWeight = useMemo(
		() => safeCriteria.reduce((acc, c) => acc + (weights[c.key] ?? 5), 0),
		[safeCriteria, weights],
	);

	const ranked = useMemo(() => {
		return safeOptions
			.map((opt) => {
				const weightedSum = safeCriteria.reduce((sum, c) => {
					const w = weights[c.key] ?? 5;
					const s = typeof opt.scores?.[c.key] === "number" ? opt.scores[c.key]! : 0;
					return sum + w * s;
				}, 0);
				const score = totalWeight > 0 ? weightedSum / totalWeight : 0;
				return { opt, score };
			})
			.sort((a, b) => b.score - a.score);
	}, [safeOptions, safeCriteria, weights, totalWeight]);

	const updateWeight = (key: string, value: number) => {
		const next = { ...weights, [key]: value };
		setWeights(next);
		host.mergeCardState({ [stateKey]: next });
	};

	const buildChoiceText = (optLabel: string, score: number) => {
		const weightSummary = safeCriteria.map((c) => `${c.label}=${weights[c.key] ?? 5}`).join(", ");
		return `Decision (${title ?? "Options"}): I choose "${optLabel}" (weighted score ${score.toFixed(1)}/10 with weights: ${weightSummary}).`;
	};

	const chooseOption = async (optLabel: string, optId: string, score: number) => {
		setSendingId(optId);
		try {
			await host.sendToAgent(buildChoiceText(optLabel, score));
			host.markSubmitted(`Chose "${optLabel}" (${score.toFixed(1)}/10)`);
		} finally {
			setSendingId(null);
		}
	};

	const draftOption = (optLabel: string, score: number) => {
		host.addToDraft?.(buildChoiceText(optLabel, score));
	};

	return (
		<div className="anw-genui-panel anw-genui-decision">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<SlidersHorizontal size={14} />
					<span className="anw-genui-panel-title">{title ?? "Decision Matrix"}</span>
				</div>
				<span className="anw-genui-muted">Adjust weights to re-rank live</span>
			</div>

			<div className="anw-genui-weights-grid">
				{safeCriteria.map((c) => {
					const val = weights[c.key] ?? 5;
					return (
						<label className="anw-genui-weight-item" key={c.key}>
							<div className="anw-genui-weight-head">
								<span>{c.label}</span>
								<span className="anw-genui-mono">{val}</span>
							</div>
							<input
								max={10}
								min={0}
								onChange={(e) => updateWeight(c.key, Number(e.target.value))}
								step={1}
								type="range"
								value={val}
							/>
						</label>
					);
				})}
			</div>

			<div className="anw-genui-decision-options">
				{ranked.map(({ opt, score }, rankIdx) => (
					<div className={`anw-genui-decision-card ${rankIdx === 0 ? "is-winner" : ""}`} key={opt.id}>
						<div className="anw-genui-decision-top">
							<div className="anw-genui-panel-title-group">
								<span className="anw-genui-rank">#{rankIdx + 1}</span>
								<span className="anw-genui-decision-name">{opt.label}</span>
								{opt.recommended ? <span className="anw-genui-pill is-info">Recommended</span> : null}
							</div>
							<span className="anw-genui-decision-score">{score.toFixed(1)} / 10</span>
						</div>
						{opt.summary ? <div className="anw-genui-muted">{opt.summary}</div> : null}

						<div className="anw-genui-score-bars">
							{safeCriteria.map((c) => {
								const s = typeof opt.scores?.[c.key] === "number" ? opt.scores[c.key]! : 0;
								return (
									<div className="anw-genui-score-bar-row" key={c.key}>
										<span className="anw-genui-score-bar-label">{c.label}</span>
										<div className="anw-genui-score-track">
											<div
												className="anw-genui-score-fill"
												style={{ width: `${Math.min(100, Math.max(0, s * 10))}%` }}
											/>
										</div>
										<span className="anw-genui-mono">{s}</span>
									</div>
								);
							})}
						</div>

						{opt.pros?.length || opt.cons?.length ? (
							<div className="anw-genui-pros-cons">
								{opt.pros?.map((p) => (
									<span className="anw-genui-pro-tag" key={`p:${p}`}>
										+ {p}
									</span>
								))}
								{opt.cons?.map((c) => (
									<span className="anw-genui-con-tag" key={`c:${c}`}>
										− {c}
									</span>
								))}
							</div>
						) : null}

						<div className="anw-genui-decision-foot">
							<Button
								density="compact"
								disabled={sendingId !== null}
								hierarchy={rankIdx === 0 ? "primary" : "secondary"}
								onClick={() => void chooseOption(opt.label, opt.id, score)}
								pending={sendingId === opt.id}
								type="button"
							>
								{sendingId === opt.id ? "Sending…" : `${submitLabel ?? "Choose"} ${opt.label}`}
							</Button>
							{host.addToDraft ? (
								<Button
									density="compact"
									disabled={sendingId !== null}
									hierarchy="tertiary"
									onClick={() => draftOption(opt.label, score)}
									type="button"
								>
									Add to draft
								</Button>
							) : null}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
