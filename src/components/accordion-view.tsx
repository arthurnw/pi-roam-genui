// Collapsible disclosure sections supporting nested OpenUI components or text.

import { ChevronDown, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import type { AccordionProps } from "../openui/dev-specs.ts";
import { type RenderNodeFn, renderNestedContent } from "./nested-content.tsx";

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
						{isOpen ? (
							<div className="anw-genui-acc-body">{renderNestedContent(item.content, renderNode)}</div>
						) : null}
					</div>
				);
			})}
		</div>
	);
}
