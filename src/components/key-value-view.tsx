// Compact 1- or 2-column metadata key/value grid with optional monospace and copy buttons.

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import type { KeyValueProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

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
