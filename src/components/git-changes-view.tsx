// Branch/working-tree changed files & commits viewer with click-to-open in Pi Files/Changes.

import { ExternalLink, GitBranch, GitCommitHorizontal, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { GitChangesProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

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
						<div className="anw-genui-filter-pills" role="tablist">
							<button
								aria-selected={tab === "files"}
								className={`anw-genui-filter-pill ${tab === "files" ? "is-active" : ""}`}
								onClick={() => setTab("files")}
								role="tab"
								type="button"
							>
								Files ({safeFiles.length})
							</button>
							<button
								aria-selected={tab === "commits"}
								className={`anw-genui-filter-pill ${tab === "commits" ? "is-active" : ""}`}
								onClick={() => setTab("commits")}
								role="tab"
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
