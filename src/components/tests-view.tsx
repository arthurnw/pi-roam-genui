// Test run report with pass/fail/skip filter tabs and clickable file:line links.

import { CheckCircle2, CircleSlash, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import type { TestsProps } from "../openui/dev-specs.ts";
import { FileLinkChip } from "./file-link-chip.tsx";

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
				<div className="anw-genui-filter-pills" role="tablist">
					{(["all", "fail", "pass", "skip"] as const).map((k) => {
						const count = k === "all" ? counts.total : counts[k];
						if (k !== "all" && count === 0) return null;
						return (
							<button
								aria-selected={filter === k}
								className={`anw-genui-filter-pill ${filter === k ? "is-active" : ""}`}
								key={k}
								onClick={() => setFilter(k)}
								role="tab"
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
