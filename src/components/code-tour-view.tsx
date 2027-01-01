// Guided multi-file code walkthrough with live Pi Files loading, Shiki syntax coloring, and highlighted line ranges.

import { useCodeColors } from "@earendil-works/pi-roam/v1/web";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { CodeTourProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";
import { FileLinkChip } from "./file-link-chip.tsx";
import { languageFromPath, renderSyntaxTokens } from "./syntax-line.tsx";

export function CodeTourView({ title, steps }: CodeTourProps) {
	const host = useGenuiHost();
	const { readFileText } = host;
	const safeSteps = Array.isArray(steps) ? steps : [];
	const stateKey = `__tour_${title ?? "default"}`;
	const persistedStep = typeof host.cardState[stateKey] === "number" ? (host.cardState[stateKey] as number) : 0;

	const [index, setIndex] = useState(() => Math.max(0, Math.min(persistedStep, Math.max(0, safeSteps.length - 1))));
	const [loadedCode, setLoadedCode] = useState<{ lines: string[]; baseLine: number } | null>(null);
	const [loadingFile, setLoadingFile] = useState(false);

	const step = safeSteps[index];

	const goTo = (nextIdx: number) => {
		const clamped = Math.max(0, Math.min(nextIdx, safeSteps.length - 1));
		setIndex(clamped);
		host.mergeCardState({ [stateKey]: clamped });
	};

	useEffect(() => {
		if (!step || step.code !== undefined) {
			setLoadedCode(null);
			return;
		}
		let cancelled = false;
		setLoadingFile(true);
		void readFileText(step.file).then((text) => {
			if (cancelled) return;
			setLoadingFile(false);
			if (text === null) {
				setLoadedCode(null);
				return;
			}
			const allLines = text.replace(/\r\n/g, "\n").split("\n");
			const targetStart = Math.max(1, step.startLine ?? 1);
			const targetEnd = Math.min(allLines.length, step.endLine ?? targetStart + 18);
			const sliceStart = Math.max(1, targetStart - 3);
			const sliceEnd = Math.min(allLines.length, targetEnd + 3);
			setLoadedCode({
				lines: allLines.slice(sliceStart - 1, sliceEnd),
				baseLine: sliceStart,
			});
		});
		return () => {
			cancelled = true;
		};
	}, [step, readFileText]);

	const codeLines = useMemo(
		() => (step?.code !== undefined ? step.code.replace(/\r\n/g, "\n").split("\n") : (loadedCode?.lines ?? [])),
		[step?.code, loadedCode?.lines],
	);
	const codeText = useMemo(() => codeLines.join("\n"), [codeLines]);
	const language = useMemo(() => (step ? languageFromPath(step.file) : undefined), [step]);
	const shown = useMemo(
		() => (codeLines.length > 0 ? { from: 0, to: Math.min(codeLines.length, 300) } : undefined),
		[codeLines.length],
	);
	const colors = useCodeColors(codeText, language, shown);

	if (!step) {
		return <div className="anw-genui-panel anw-genui-empty">Empty code tour.</div>;
	}

	const baseLine = step.code !== undefined ? (step.startLine ?? 1) : (loadedCode?.baseLine ?? 1);
	const hlStart = step.startLine ?? baseLine;
	const hlEnd = step.endLine ?? hlStart;

	return (
		<div className="anw-genui-panel anw-genui-tour">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<span className="anw-genui-panel-title">{title ?? "Code Tour"}</span>
					<span className="anw-genui-pill is-info">
						Step {index + 1} / {safeSteps.length}
					</span>
				</div>
				<div className="anw-genui-panel-actions">
					<button
						className="anw-genui-mini-btn"
						disabled={index === 0}
						onClick={() => goTo(index - 1)}
						type="button"
					>
						<ChevronLeft size={13} />
						<span>Prev</span>
					</button>
					<button
						className="anw-genui-mini-btn"
						disabled={index >= safeSteps.length - 1}
						onClick={() => goTo(index + 1)}
						type="button"
					>
						<span>Next</span>
						<ChevronRight size={13} />
					</button>
				</div>
			</div>

			<div className="anw-genui-tour-tabs" role="tablist">
				{safeSteps.map((s, i) => (
					<button
						aria-selected={i === index}
						className={`anw-genui-tour-tab ${i === index ? "is-active" : ""}`}
						key={`${s.file}:${s.startLine ?? 0}:${s.title}`}
						onClick={() => goTo(i)}
						role="tab"
						type="button"
					>
						<span className="anw-genui-tour-idx">{i + 1}</span>
						<span>{s.title}</span>
					</button>
				))}
			</div>

			<div className="anw-genui-tour-step">
				<div className="anw-genui-tour-step-head">
					<strong>{step.title}</strong>
					<FileLinkChip
						file={step.file}
						label={
							step.startLine
								? step.endLine && step.endLine !== step.startLine
									? `${step.file}:${step.startLine}-${step.endLine}`
									: `${step.file}:${step.startLine}`
								: step.file
						}
						line={step.startLine}
					/>
				</div>
				<div className="anw-genui-tour-note">{step.note}</div>
				{loadingFile ? (
					<div className="anw-genui-empty">Loading {step.file}…</div>
				) : codeLines.length > 0 ? (
					<div className="anw-genui-code-box">
						<table className="anw-genui-diff-table">
							<tbody>
								{codeLines.map((line, i) => {
									const num = baseLine + i;
									const highlighted = step.startLine !== undefined && num >= hlStart && num <= hlEnd;
									const tokens = i >= colors.from ? colors.lines[i - colors.from] : undefined;
									return (
										<tr className={`anw-genui-tour-line ${highlighted ? "is-highlight" : ""}`} key={num}>
											<td className="anw-genui-diff-num">{num}</td>
											<td className="anw-genui-diff-code">
												<code>{renderSyntaxTokens(tokens, line)}</code>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				) : null}
			</div>
		</div>
	);
}
