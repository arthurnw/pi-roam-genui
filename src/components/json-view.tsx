// Collapsible syntax-tinted JSON viewer with one-click copy.

import { Braces, Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { useMemo, useState } from "react";
import type { JsonProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

function JsonNode({
	name,
	value,
	depth,
	defaultExpandedDepth,
}: {
	readonly name?: string;
	readonly value: unknown;
	readonly depth: number;
	readonly defaultExpandedDepth: number;
}) {
	const isArray = Array.isArray(value);
	const isObject = value !== null && typeof value === "object";
	const [expanded, setExpanded] = useState(depth < defaultExpandedDepth);

	if (!isObject) {
		const cls =
			value === null
				? "is-null"
				: typeof value === "string"
					? "is-str"
					: typeof value === "number"
						? "is-num"
						: typeof value === "boolean"
							? "is-bool"
							: "is-null";
		const rendered = typeof value === "string" ? JSON.stringify(value) : String(value);
		return (
			<div className="anw-genui-json-leaf">
				{name !== undefined ? <span className="anw-genui-json-key">{name}: </span> : null}
				<span className={`anw-genui-json-val ${cls}`}>{rendered}</span>
			</div>
		);
	}

	const entries = isArray
		? (value as unknown[]).map((v, i) => [String(i), v] as const)
		: Object.entries(value as Record<string, unknown>);
	const openBrace = isArray ? "[" : "{";
	const closeBrace = isArray ? "]" : "}";

	if (entries.length === 0) {
		return (
			<div className="anw-genui-json-leaf">
				{name !== undefined ? <span className="anw-genui-json-key">{name}: </span> : null}
				<span className="anw-genui-json-punct">
					{openBrace}
					{closeBrace}
				</span>
			</div>
		);
	}

	return (
		<div className="anw-genui-json-branch">
			<button
				aria-expanded={expanded}
				className="anw-genui-json-toggle"
				onClick={() => setExpanded((v) => !v)}
				type="button"
			>
				{expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
				{name !== undefined ? <span className="anw-genui-json-key">{name}: </span> : null}
				<span className="anw-genui-json-punct">{openBrace}</span>
				{!expanded ? (
					<span className="anw-genui-json-summary">
						{entries.length}{" "}
						{isArray ? (entries.length === 1 ? "item" : "items") : entries.length === 1 ? "key" : "keys"}
						{closeBrace}
					</span>
				) : null}
			</button>
			{expanded ? (
				<div className="anw-genui-json-children">
					{entries.map(([k, v]) => (
						<JsonNode
							defaultExpandedDepth={defaultExpandedDepth}
							depth={depth + 1}
							key={k}
							name={isArray ? undefined : k}
							value={v}
						/>
					))}
					<div className="anw-genui-json-punct">{closeBrace}</div>
				</div>
			) : null}
		</div>
	);
}

export function JsonView(props: JsonProps) {
	const { data, title, collapsed = false, maxDepth = 2 } = props;
	const host = useGenuiHost();
	const [copied, setCopied] = useState(false);

	const parsedData = useMemo(() => {
		if (typeof data === "string") {
			try {
				return JSON.parse(data) as unknown;
			} catch {
				return data;
			}
		}
		return data;
	}, [data]);

	const serialized = useMemo(() => {
		try {
			return JSON.stringify(parsedData, null, 2);
		} catch {
			return String(parsedData);
		}
	}, [parsedData]);

	const handleCopy = async () => {
		const ok = await host.copyText(serialized);
		if (ok) {
			setCopied(true);
			setTimeout(() => setCopied(false), 1400);
		}
	};

	const defaultExpandedDepth = collapsed ? 0 : Math.max(1, maxDepth);

	return (
		<div className="anw-genui-panel anw-genui-json">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<Braces size={13} />
					<span className="anw-genui-panel-title">{title || "JSON"}</span>
				</div>
				<button
					aria-label="Copy JSON"
					className="anw-genui-mini-btn"
					onClick={() => void handleCopy()}
					title="Copy JSON"
					type="button"
				>
					{copied ? <Check size={12} /> : <Copy size={12} />}
					<span>{copied ? "Copied" : "Copy"}</span>
				</button>
			</div>
			<div className="anw-genui-json-tree">
				<JsonNode defaultExpandedDepth={defaultExpandedDepth} depth={0} value={parsedData} />
			</div>
		</div>
	);
}
