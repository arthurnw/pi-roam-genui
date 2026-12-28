// 7 dev-native OpenUI components for anw.genui:
// Diff, Tests, Acceptance, Decision, GitChanges, Plan, CodeTour.
// All render directly in Pi Roam's DOM using Pi's semantic tokens and native host hooks.

import {
	AlertCircle,
	Check,
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	Circle,
	CircleSlash,
	Copy,
	ExternalLink,
	FileCode2,
	GitBranch,
	GitCommitHorizontal,
	Loader2,
	Search,
	SlidersHorizontal,
	XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type {
	AcceptanceProps,
	CodeTourProps,
	DecisionProps,
	DiffProps,
	GitChangesProps,
	PlanProps,
	PlanStep,
	TestsProps,
} from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

// ---------------------------------------------------------------------------
// Shared small helpers
// ---------------------------------------------------------------------------

function FileLinkChip({ file, line, label }: { file: string; line?: number; label?: string }) {
	const host = useGenuiHost();
	const display = label ?? (line ? `${file}:${line}` : file);
	return (
		<button
			className="anw-genui-file-chip"
			onClick={(e) => host.openFile(file, line, e.currentTarget)}
			title={`Open ${display} in Files`}
			type="button"
		>
			<FileCode2 size={12} />
			<span>{display}</span>
		</button>
	);
}

type DiffLine = {
	kind: "hunk" | "add" | "del" | "ctx" | "meta";
	oldNum?: number;
	newNum?: number;
	text: string;
};

function parseUnifiedPatch(patch: string): DiffLine[] {
	const lines = patch.replace(/\r\n/g, "\n").split("\n");
	const out: DiffLine[] = [];
	let oldLine = 0;
	let newLine = 0;

	for (const raw of lines) {
		if (raw.startsWith("@@")) {
			const m = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(raw);
			if (m) {
				oldLine = Number(m[1]);
				newLine = Number(m[2]);
			}
			out.push({ kind: "hunk", text: raw });
		} else if (
			raw.startsWith("+++") ||
			raw.startsWith("---") ||
			raw.startsWith("diff ") ||
			raw.startsWith("index ")
		) {
			out.push({ kind: "meta", text: raw });
		} else if (raw.startsWith("+")) {
			out.push({ kind: "add", newNum: newLine++, text: raw.slice(1) });
		} else if (raw.startsWith("-")) {
			out.push({ kind: "del", oldNum: oldLine++, text: raw.slice(1) });
		} else {
			out.push({
				kind: "ctx",
				oldNum: oldLine > 0 ? oldLine++ : undefined,
				newNum: newLine > 0 ? newLine++ : undefined,
				text: raw.startsWith(" ") ? raw.slice(1) : raw,
			});
		}
	}
	return out;
}

/** Simple Myers/LCS line diff for small before/after snippets when `patch` is not supplied. */
function computeLineDiff(oldText: string, newText: string): DiffLine[] {
	const a = oldText.replace(/\r\n/g, "\n").split("\n");
	const b = newText.replace(/\r\n/g, "\n").split("\n");
	const n = a.length;
	const m = b.length;

	// Guard against huge inputs with a simple fallback.
	if (n * m > 250_000) {
		return [
			...a.map((text, i) => ({ kind: "del" as const, oldNum: i + 1, text })),
			...b.map((text, i) => ({ kind: "add" as const, newNum: i + 1, text })),
		];
	}

	const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) {
			dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
		}
	}

	const out: DiffLine[] = [];
	let i = 0;
	let j = 0;
	while (i < n && j < m) {
		if (a[i] === b[j]) {
			out.push({ kind: "ctx", oldNum: i + 1, newNum: j + 1, text: a[i]! });
			i++;
			j++;
		} else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
			out.push({ kind: "del", oldNum: i + 1, text: a[i]! });
			i++;
		} else {
			out.push({ kind: "add", newNum: j + 1, text: b[j]! });
			j++;
		}
	}
	while (i < n) out.push({ kind: "del", oldNum: i + 1, text: a[i++]! });
	while (j < m) out.push({ kind: "add", newNum: j + 1, text: b[j++]! });
	return out;
}

// ---------------------------------------------------------------------------
// 1. Diff
// ---------------------------------------------------------------------------

export function DiffView({ path, patch, oldText, newText, title }: DiffProps) {
	const host = useGenuiHost();
	const [copied, setCopied] = useState(false);

	const diffLines = useMemo(() => {
		if (patch) return parseUnifiedPatch(patch);
		if (oldText !== undefined || newText !== undefined) {
			return computeLineDiff(oldText ?? "", newText ?? "");
		}
		return [];
	}, [patch, oldText, newText]);

	const stats = useMemo(() => {
		let added = 0;
		let removed = 0;
		for (const l of diffLines) {
			if (l.kind === "add") added++;
			else if (l.kind === "del") removed++;
		}
		return { added, removed };
	}, [diffLines]);

	const handleCopy = async () => {
		const raw =
			patch ??
			diffLines
				.map((l) => (l.kind === "add" ? `+${l.text}` : l.kind === "del" ? `-${l.text}` : ` ${l.text}`))
				.join("\n");
		const ok = await host.copyText(raw);
		if (ok) {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		}
	};

	return (
		<div className="anw-genui-panel anw-genui-diff">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					{title ? <span className="anw-genui-panel-title">{title}</span> : null}
					<FileLinkChip file={path} />
					<span className="anw-genui-diff-stats">
						<span className="anw-genui-stat-add">+{stats.added}</span>
						<span className="anw-genui-stat-del">-{stats.removed}</span>
					</span>
				</div>
				<div className="anw-genui-panel-actions">
					<button className="anw-genui-mini-btn" onClick={handleCopy} type="button">
						{copied ? <Check size={12} /> : <Copy size={12} />}
						<span>{copied ? "Copied" : "Copy"}</span>
					</button>
					<button className="anw-genui-mini-btn" onClick={() => host.openChanges()} type="button">
						<ExternalLink size={12} />
						<span>Changes</span>
					</button>
				</div>
			</div>
			<div className="anw-genui-diff-body">
				{diffLines.length === 0 ? (
					<div className="anw-genui-empty">No diff lines to display.</div>
				) : (
					<table className="anw-genui-diff-table">
						<tbody>
							{diffLines.map((line, idx) => (
								<tr
									className={`anw-genui-diff-row is-${line.kind}`}
									key={`${line.kind}:${line.oldNum ?? "x"}:${line.newNum ?? "x"}:${line.text.slice(0, 24)}:${idx > 0 ? (diffLines[idx - 1]?.oldNum ?? "") : ""}`}
								>
									<td className="anw-genui-diff-num">{line.oldNum ?? ""}</td>
									<td className="anw-genui-diff-num">{line.newNum ?? ""}</td>
									<td className="anw-genui-diff-sigil">
										{line.kind === "add" ? "+" : line.kind === "del" ? "-" : line.kind === "hunk" ? "@@" : ""}
									</td>
									<td className="anw-genui-diff-code">
										<code>{line.text}</code>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------
// 2. Tests
// ---------------------------------------------------------------------------

export function TestsView({ title, cases, summary }: TestsProps) {
	const [filter, setFilter] = useState<"all" | "fail" | "pass" | "skip">("all");
	const [expanded, setExpanded] = useState<Record<number, boolean>>({});

	const safeCases = Array.isArray(cases) ? cases : [];
	const counts = useMemo(() => {
		let pass = 0;
		let fail = 0;
		let skip = 0;
		for (const c of safeCases) {
			if (c.status === "pass") pass++;
			else if (c.status === "fail") fail++;
			else skip++;
		}
		return { pass, fail, skip, total: safeCases.length };
	}, [safeCases]);

	const sorted = useMemo(() => {
		const rank = { fail: 0, skip: 1, pass: 2 } as const;
		return safeCases
			.map((item, idx) => ({ item, idx }))
			.filter(({ item }) => filter === "all" || item.status === filter)
			.sort((a, b) => rank[a.item.status] - rank[b.item.status]);
	}, [safeCases, filter]);

	const passPct = counts.total > 0 ? Math.round((counts.pass / counts.total) * 100) : 0;

	return (
		<div className="anw-genui-panel anw-genui-tests">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<span className="anw-genui-panel-title">{title ?? "Test Run"}</span>
					<span className={`anw-genui-pill ${counts.fail > 0 ? "is-danger" : "is-success"}`}>
						{counts.fail > 0 ? `${counts.fail} failed` : `${counts.pass}/${counts.total} passed`}
					</span>
				</div>
				<div className="anw-genui-filter-pills">
					{(["all", "fail", "pass", "skip"] as const).map((k) => {
						const count = k === "all" ? counts.total : counts[k];
						if (k !== "all" && count === 0) return null;
						return (
							<button
								className={`anw-genui-filter-pill ${filter === k ? "is-active" : ""}`}
								key={k}
								onClick={() => setFilter(k)}
								type="button"
							>
								{k} ({count})
							</button>
						);
					})}
				</div>
			</div>

			{summary ? <div className="anw-genui-subnote">{summary}</div> : null}

			<div className="anw-genui-ratio-bar" title={`${passPct}% passing`}>
				{counts.pass > 0 ? (
					<div
						className="anw-genui-ratio-seg is-pass"
						style={{ width: `${(counts.pass / counts.total) * 100}%` }}
					/>
				) : null}
				{counts.fail > 0 ? (
					<div
						className="anw-genui-ratio-seg is-fail"
						style={{ width: `${(counts.fail / counts.total) * 100}%` }}
					/>
				) : null}
				{counts.skip > 0 ? (
					<div
						className="anw-genui-ratio-seg is-skip"
						style={{ width: `${(counts.skip / counts.total) * 100}%` }}
					/>
				) : null}
			</div>

			<div className="anw-genui-list">
				{sorted.map(({ item, idx }) => {
					const isFail = item.status === "fail";
					const isOpen = expanded[idx] ?? isFail;
					return (
						<div className={`anw-genui-test-row is-${item.status}`} key={idx}>
							<div className="anw-genui-test-main">
								<span className="anw-genui-status-icon">
									{item.status === "pass" ? (
										<CheckCircle2 size={14} />
									) : item.status === "fail" ? (
										<XCircle size={14} />
									) : (
										<CircleSlash size={14} />
									)}
								</span>
								<button
									className="anw-genui-test-name"
									onClick={() => item.message && setExpanded((prev) => ({ ...prev, [idx]: !isOpen }))}
									type="button"
								>
									{item.suite ? <span className="anw-genui-muted">{item.suite} › </span> : null}
									<span>{item.name}</span>
								</button>
								<div className="anw-genui-row-right">
									{item.file ? <FileLinkChip file={item.file} line={item.line} /> : null}
									{typeof item.durationMs === "number" ? (
										<span className="anw-genui-duration">{item.durationMs}ms</span>
									) : null}
								</div>
							</div>
							{item.message && isOpen ? <pre className="anw-genui-test-msg">{item.message}</pre> : null}
						</div>
					);
				})}
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------
// 3. Acceptance
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// 4. Decision (weighted criteria matrix with live server-persisted sliders)
// ---------------------------------------------------------------------------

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

	const chooseOption = async (optLabel: string, optId: string, score: number) => {
		setSendingId(optId);
		const weightSummary = safeCriteria.map((c) => `${c.label}=${weights[c.key] ?? 5}`).join(", ");
		try {
			await host.sendToAgent(
				`Decision (${title ?? "Options"}): I choose "${optLabel}" (weighted score ${score.toFixed(1)}/10 with weights: ${weightSummary}).`,
			);
		} finally {
			setSendingId(null);
		}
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
							<button
								className={`anw-genui-action-btn ${rankIdx === 0 ? "is-primary" : ""}`}
								disabled={sendingId !== null}
								onClick={() => void chooseOption(opt.label, opt.id, score)}
								type="button"
							>
								{sendingId === opt.id ? "Sending…" : `${submitLabel ?? "Choose"} ${opt.label}`}
							</button>
						</div>
					</div>
				))}
			</div>
		</div>
	);
}

// ---------------------------------------------------------------------------
// 5. GitChanges
// ---------------------------------------------------------------------------

const GIT_STATUS_BADGE: Record<string, { letter: string; cls: string }> = {
	added: { letter: "A", cls: "is-success" },
	modified: { letter: "M", cls: "is-warning" },
	deleted: { letter: "D", cls: "is-danger" },
	renamed: { letter: "R", cls: "is-info" },
	copied: { letter: "C", cls: "is-info" },
	typechange: { letter: "T", cls: "is-warning" },
};

export function GitChangesView({ title, branch, base, files, commits }: GitChangesProps) {
	const host = useGenuiHost();
	const [query, setQuery] = useState("");
	const [tab, setTab] = useState<"files" | "commits">("files");

	const safeFiles = Array.isArray(files) ? files : [];
	const safeCommits = Array.isArray(commits) ? commits : [];

	const totals = useMemo(() => {
		let added = 0;
		let removed = 0;
		for (const f of safeFiles) {
			added += f.added ?? 0;
			removed += f.removed ?? 0;
		}
		return { added, removed };
	}, [safeFiles]);

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return safeFiles;
		return safeFiles.filter((f) => f.path.toLowerCase().includes(q));
	}, [safeFiles, query]);

	return (
		<div className="anw-genui-panel anw-genui-git">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<GitBranch size={14} />
					<span className="anw-genui-panel-title">{title ?? "Git Changes"}</span>
					{branch ? (
						<span className="anw-genui-pill is-info">
							{branch}
							{base ? ` → ${base}` : ""}
						</span>
					) : null}
					<span className="anw-genui-diff-stats">
						<span className="anw-genui-stat-add">+{totals.added}</span>
						<span className="anw-genui-stat-del">-{totals.removed}</span>
					</span>
				</div>
				<div className="anw-genui-panel-actions">
					{safeCommits.length > 0 ? (
						<div className="anw-genui-filter-pills">
							<button
								className={`anw-genui-filter-pill ${tab === "files" ? "is-active" : ""}`}
								onClick={() => setTab("files")}
								type="button"
							>
								Files ({safeFiles.length})
							</button>
							<button
								className={`anw-genui-filter-pill ${tab === "commits" ? "is-active" : ""}`}
								onClick={() => setTab("commits")}
								type="button"
							>
								Commits ({safeCommits.length})
							</button>
						</div>
					) : null}
					<button className="anw-genui-mini-btn" onClick={() => host.openChanges()} type="button">
						<ExternalLink size={12} />
						<span>Changes</span>
					</button>
				</div>
			</div>

			{tab === "files" ? (
				<>
					{safeFiles.length > 6 ? (
						<div className="anw-genui-search-wrap">
							<Search size={12} />
							<input
								className="anw-genui-search-input"
								onChange={(e) => setQuery(e.target.value)}
								placeholder="Filter changed files…"
								type="text"
								value={query}
							/>
						</div>
					) : null}
					<div className="anw-genui-list">
						{filtered.length === 0 ? (
							<div className="anw-genui-empty">
								{safeFiles.length === 0 ? "Working tree clean." : "No matching files."}
							</div>
						) : (
							filtered.map((f, idx) => {
								const badge = GIT_STATUS_BADGE[f.status] ?? { letter: "M", cls: "is-warning" };
								return (
									<button
										className="anw-genui-git-file-row"
										key={`${f.path}-${idx}`}
										onClick={(e) => host.openFile(f.path, undefined, e.currentTarget)}
										type="button"
									>
										<span className={`anw-genui-git-badge ${badge.cls}`}>{badge.letter}</span>
										<span className="anw-genui-git-path">
											{f.previous ? `${f.previous} → ${f.path}` : f.path}
										</span>
										<span className="anw-genui-diff-stats">
											{typeof f.added === "number" ? (
												<span className="anw-genui-stat-add">+{f.added}</span>
											) : null}
											{typeof f.removed === "number" ? (
												<span className="anw-genui-stat-del">-{f.removed}</span>
											) : null}
										</span>
									</button>
								);
							})
						)}
					</div>
				</>
			) : (
				<div className="anw-genui-list">
					{safeCommits.map((c, idx) => (
						<div className="anw-genui-commit-row" key={`${c.id}-${idx}`}>
							<GitCommitHorizontal size={14} />
							<span className="anw-genui-mono anw-genui-commit-sha">{c.id}</span>
							<span className="anw-genui-commit-msg">{c.summary}</span>
							{c.author ? <span className="anw-genui-muted">{c.author}</span> : null}
						</div>
					))}
				</div>
			)}
		</div>
	);
}

// ---------------------------------------------------------------------------
// 6. Plan (interactive step tracker persisted to server state)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// 7. CodeTour (multi-file guided walkthrough with live Pi Files loading)
// ---------------------------------------------------------------------------

export function CodeTourView({ title, steps }: CodeTourProps) {
	const host = useGenuiHost();
	const safeSteps = Array.isArray(steps) ? steps : [];
	const stateKey = `__tour_${title ?? "default"}`;
	const persistedStep = typeof host.cardState[stateKey] === "number" ? (host.cardState[stateKey] as number) : 0;

	const [index, setIndex] = useState(() => Math.max(0, Math.min(persistedStep, Math.max(0, safeSteps.length - 1))));
	const [loadedCode, setLoadedCode] = useState<{ key: string; lines: string[]; baseLine: number } | null>(null);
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
		const cacheKey = `${step.file}:${step.startLine ?? 1}:${step.endLine ?? ""}`;
		let cancelled = false;
		setLoadingFile(true);
		void host.readFileText(step.file).then((text) => {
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
				key: cacheKey,
				lines: allLines.slice(sliceStart - 1, sliceEnd),
				baseLine: sliceStart,
			});
		});
		return () => {
			cancelled = true;
		};
	}, [step, host]);

	if (!step) {
		return <div className="anw-genui-panel anw-genui-empty">Empty code tour.</div>;
	}

	const codeLines = step.code !== undefined ? step.code.replace(/\r\n/g, "\n").split("\n") : (loadedCode?.lines ?? []);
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

			<div className="anw-genui-tour-tabs">
				{safeSteps.map((s, i) => (
					<button
						className={`anw-genui-tour-tab ${i === index ? "is-active" : ""}`}
						key={`${s.file}:${s.startLine ?? 0}:${s.title}`}
						onClick={() => goTo(i)}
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
									return (
										<tr className={`anw-genui-tour-line ${highlighted ? "is-highlight" : ""}`} key={num}>
											<td className="anw-genui-diff-num">{num}</td>
											<td className="anw-genui-diff-code">
												<code>{line}</code>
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
