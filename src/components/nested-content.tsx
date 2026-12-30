// Shared helper for rendering nested OpenUI nodes or scalar values inside Tabs / Accordion panels.

import type { ReactNode } from "react";

export type RenderNodeFn = (value: unknown) => ReactNode;

export function renderNestedContent(value: unknown, renderNode?: RenderNodeFn): ReactNode {
	if (value === null || value === undefined) return null;
	if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
		return <div className="anw-genui-text-content">{String(value)}</div>;
	}
	if (renderNode) return renderNode(value);
	return <pre className="anw-genui-inline-pre">{JSON.stringify(value, null, 2)}</pre>;
}
