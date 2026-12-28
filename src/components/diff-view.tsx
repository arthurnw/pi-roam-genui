// Unified code diff viewer with syntax tinting, +/- counts, and click-to-open in Pi Files/Changes.

import { Check, Copy, ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";
import type { DiffProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";
import { FileLinkChip } from "./file-link-chip.tsx";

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
