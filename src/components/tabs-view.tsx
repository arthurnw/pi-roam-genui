// Compact tabbed container supporting nested OpenUI components or text panels.

import { useMemo, useState } from "react";
import type { TabsProps } from "../openui/dev-specs.ts";
import { type RenderNodeFn, renderNestedContent } from "./nested-content.tsx";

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
					{renderNestedContent(current.content, renderNode)}
				</div>
			) : null}
		</div>
	);
}
