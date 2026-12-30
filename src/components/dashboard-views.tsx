// Compact dashboard primitives for anw.genui:
// Tabs, Accordion, Stat (with inline SVG sparkline), KeyValue, and collapsible/copyable Json viewer.

import { Braces, Check, ChevronDown, ChevronRight, Copy, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { AccordionProps, JsonProps, KeyValueProps, StatProps, TabsProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

type RenderNodeFn = (value: unknown) => ReactNode;

function renderContent(value: unknown, renderNode?: RenderNodeFn): ReactNode {
	if (value === null || value === undefined) return null;
	if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
		return <div className="anw-genui-text-content">{String(value)}</div>;
	}
	if (renderNode) return renderNode(value);
	return <pre className="anw-genui-inline-pre">{JSON.stringify(value, null, 2)}</pre>;
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

export function TabsView(props: TabsProps & { readonly renderNode?: RenderNodeFn }) {
	const { items, defaultTab, title, renderNode } = props;
	const safeItems = useMemo(
		() =>
			(Array.isArray(items) ? items : []).map((item, idx) => ({
				id: item.id || `tab-${idx}`,
				label: item.label,
				badge: item.badge,
				content: item.content,
			})),
		[items],
	);

	const initialId = useMemo(() => {
		if (defaultTab) {
			const found = safeItems.find((t) => t.id === defaultTab || t.label === defaultTab);
			if (found) return found.id;
		}
		return safeItems[0]?.id ?? "";
	}, [defaultTab, safeItems]);

	const [activeId, setActiveId] = useState(initialId);
	const current = safeItems.find((t) => t.id === activeId) ?? safeItems[0];

	return (
		<div className="anw-genui-panel anw-genui-tabs">
			<div className="anw-genui-tabs-header">
				{title ? <span className="anw-genui-panel-title">{title}</span> : null}
				<div className="anw-genui-tabs-bar" role="tablist">
					{safeItems.map((tab) => {
						const active = tab.id === current?.id;
						return (
							<button
								aria-selected={active}
								className={`anw-genui-tab-btn ${active ? "is-active" : ""}`}
								key={tab.id}
								onClick={() => setActiveId(tab.id)}
								role="tab"
								type="button"
							>
								<span>{tab.label}</span>
								{tab.badge ? <span className="anw-genui-tab-badge">{tab.badge}</span> : null}
							</button>
						);
					})}
				</div>
			</div>
			{current ? (
				<div className="anw-genui-tabs-panel" role="tabpanel">
					{renderContent(current.content, renderNode)}
				</div>
			) : null}
		</div>
	);
}

// ---------------------------------------------------------------------------
// Accordion
// ---------------------------------------------------------------------------

export function AccordionView(props: AccordionProps & { readonly renderNode?: RenderNodeFn }) {
	const { items, multiple = false, renderNode } = props;
	const safeItems = useMemo(
		() =>
			(Array.isArray(items) ? items : []).map((item, idx) => ({
				id: item.id || `acc-${idx}`,
				title: item.title,
				badge: item.badge,
				content: item.content,
				open: Boolean(item.open),
			})),
		[items],
	);

	const [openIds, setOpenIds] = useState<string[]>(() => safeItems.filter((i) => i.open).map((i) => i.id));

	const toggle = (id: string) => {
		setOpenIds((prev) => {
			const isOpen = prev.includes(id);
			if (isOpen) return prev.filter((x) => x !== id);
			return multiple ? [...prev, id] : [id];
		});
	};

	return (
		<div className="anw-genui-panel anw-genui-accordion">
			{safeItems.map((item) => {
				const isOpen = openIds.includes(item.id);
				return (
					<div className={`anw-genui-acc-item ${isOpen ? "is-open" : ""}`} key={item.id}>
						<button
							aria-expanded={isOpen}
							className="anw-genui-acc-trigger"
							onClick={() => toggle(item.id)}
							type="button"
						>
							<span className="anw-genui-acc-icon">
								{isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
							</span>
							<span className="anw-genui-acc-title">{item.title}</span>
							{item.badge ? <span className="anw-genui-pill is-neutral">{item.badge}</span> : null}
						</button>
						{isOpen ? <div className="anw-genui-acc-body">{renderContent(item.content, renderNode)}</div> : null}
					</div>
				);
			})}
		</div>
	);
}

// ---------------------------------------------------------------------------
// Stat (with inline SVG sparkline)
// ---------------------------------------------------------------------------

/** Build an SVG polyline `points` string for a numeric sparkline series inside width x height. */
export function buildSparklinePoints(values: readonly number[], width = 88, height = 26, pad = 2): string {
	if (values.length === 0) return "";
	if (values.length === 1) {
		const y = height / 2;
		return `${pad},${y} ${width - pad},${y}`;
	}
	const min = Math.min(...values);
	const max = Math.max(...values);
	const range = max - min || 1;
	const stepX = (width - pad * 2) / (values.length - 1);
	return values
		.map((v, idx) => {
			const x = pad + idx * stepX;
			const y = height - pad - ((v - min) / range) * (height - pad * 2);
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");
}

export function StatView(props: StatProps) {
	const { label, value, delta, trend = "flat", sparkline, note } = props;
	const points = useMemo(
		() => (Array.isArray(sparkline) && sparkline.length > 0 ? buildSparklinePoints(sparkline) : ""),
		[sparkline],
	);
	const trendClass = trend === "up" ? "is-up" : trend === "down" ? "is-down" : "is-flat";

	return (
		<div className="anw-genui-stat">
			<div className="anw-genui-stat-top">
				<span className="anw-genui-stat-label">{label}</span>
				{delta ? (
					<span className={`anw-genui-stat-delta ${trendClass}`}>
						{trend === "up" ? (
							<TrendingUp size={11} />
						) : trend === "down" ? (
							<TrendingDown size={11} />
						) : (
							<Minus size={11} />
						)}
						<span>{delta}</span>
					</span>
				) : null}
			</div>
			<div className="anw-genui-stat-main">
				<span className="anw-genui-stat-value">{String(value)}</span>
				{points ? (
					<svg
						aria-hidden="true"
						className={`anw-genui-sparkline ${trendClass}`}
						height="26"
						viewBox="0 0 88 26"
						width="88"
					>
						<polyline
							fill="none"
							points={points}
							stroke="currentColor"
							strokeLinecap="round"
							strokeWidth="1.75"
						/>
					</svg>
				) : null}
			</div>
			{note ? <div className="anw-genui-stat-note">{note}</div> : null}
		</div>
	);
}

// ---------------------------------------------------------------------------
// KeyValue
// ---------------------------------------------------------------------------

export function KeyValueView(props: KeyValueProps) {
	const { items, title, columns = 1 } = props;
	const host = useGenuiHost();
	const [copiedKey, setCopiedKey] = useState<string | null>(null);
	const safeItems = Array.isArray(items) ? items : [];

	const handleCopy = async (k: string, val: string) => {
		const ok = await host.copyText(val);
		if (ok) {
			setCopiedKey(k);
			setTimeout(() => setCopiedKey((cur) => (cur === k ? null : cur)), 1400);
		}
	};

	return (
		<div className="anw-genui-panel anw-genui-kv">
			{title ? (
				<div className="anw-genui-panel-header">
					<span className="anw-genui-panel-title">{title}</span>
				</div>
			) : null}
			<dl className={`anw-genui-kv-grid ${columns === 2 ? "is-two-col" : ""}`}>
				{safeItems.map((item, idx) => {
					const valStr = String(item.value);
					const rowKey = `${item.key}:${idx}`;
					return (
						<div className="anw-genui-kv-row" key={rowKey}>
							<dt className="anw-genui-kv-key">{item.key}</dt>
							<dd className="anw-genui-kv-val">
								<span className={item.mono ? "anw-genui-mono" : undefined}>{valStr}</span>
								{item.badge ? <span className="anw-genui-pill is-neutral">{item.badge}</span> : null}
								{item.copyable ? (
									<button
										aria-label={`Copy ${item.key}`}
										className="anw-genui-kv-copy"
										onClick={() => void handleCopy(rowKey, valStr)}
										title={`Copy ${item.key}`}
										type="button"
									>
										{copiedKey === rowKey ? <Check size={11} /> : <Copy size={11} />}
									</button>
								) : null}
							</dd>
						</div>
					);
				})}
			</dl>
		</div>
	);
}

// ---------------------------------------------------------------------------
// Json viewer (collapsible + copyable)
// ---------------------------------------------------------------------------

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
