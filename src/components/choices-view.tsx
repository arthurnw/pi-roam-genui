// Lightweight quick-pick single-or-multi choice card (faster and simpler than weighted Decision).
// Uses Pi Roam's native Elanor Button for Send and optional Add-to-draft actions.

import { Button } from "@earendil-works/elanor-react";
import { Check, CheckSquare, CircleDot, ListChecks, Square } from "lucide-react";
import { useMemo, useState } from "react";
import type { ChoiceOption, ChoicesProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";

type NormalizedChoice = {
	readonly id: string;
	readonly label: string;
	readonly description?: string;
	readonly badge?: string;
	readonly recommended?: boolean;
};

function normalizeOptions(raw: readonly ChoiceOption[]): NormalizedChoice[] {
	return raw.map((item, idx) => {
		if (typeof item === "string") {
			return { id: `opt-${idx}`, label: item };
		}
		return {
			id: item.id || `opt-${idx}`,
			label: item.label,
			description: item.description,
			badge: item.badge,
			recommended: item.recommended,
		};
	});
}

export function ChoicesView(props: ChoicesProps) {
	const { title, options, multi = false, submitLabel, note } = props;
	const host = useGenuiHost();
	const items = useMemo(() => normalizeOptions(Array.isArray(options) ? options : []), [options]);

	const stateKey = `choices:${title ?? "pick"}`;
	const initialSelected = useMemo(() => {
		const saved = host.cardState[stateKey];
		if (Array.isArray(saved)) return saved.filter((s): s is string => typeof s === "string");
		const rec = items.find((i) => i.recommended);
		return rec && !multi ? [rec.id] : [];
	}, [host.cardState, stateKey, items, multi]);

	const [selected, setSelected] = useState<string[]>(initialSelected);
	const [sending, setSending] = useState(false);

	const toggle = (id: string) => {
		const next = multi ? (selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]) : [id];
		setSelected(next);
		host.mergeCardState({ [stateKey]: next });
	};

	const pickedItems = items.filter((i) => selected.includes(i.id));

	const buildReplyText = () => {
		const header = title ? `${title}: ` : "";
		if (pickedItems.length === 1) {
			return `${header}${pickedItems[0]!.label}`;
		}
		return `${header}${pickedItems.map((p) => p.label).join(", ")}`;
	};

	const handleSend = async () => {
		if (pickedItems.length === 0) return;
		setSending(true);
		try {
			const reply = buildReplyText();
			await host.sendToAgent(reply);
			host.markSubmitted(`Selected ${pickedItems.map((p) => p.label).join(", ")}`);
		} finally {
			setSending(false);
		}
	};

	const handleDraft = () => {
		if (pickedItems.length === 0) return;
		host.addToDraft?.(buildReplyText());
	};

	return (
		<div className="anw-genui-panel anw-genui-choices">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					{multi ? <ListChecks size={13} /> : <CircleDot size={13} />}
					<span className="anw-genui-panel-title">{title || (multi ? "Select options" : "Choose an option")}</span>
				</div>
				<span className="anw-genui-muted">{multi ? "Multi-select" : "Pick one"}</span>
			</div>

			{note ? <div className="anw-genui-choices-note">{note}</div> : null}

			<div className="anw-genui-choices-list">
				{items.map((opt) => {
					const isSelected = selected.includes(opt.id);
					return (
						<button
							aria-pressed={isSelected}
							className={`anw-genui-choice-row ${isSelected ? "is-selected" : ""}`}
							key={opt.id}
							onClick={() => toggle(opt.id)}
							type="button"
						>
							<span className="anw-genui-choice-indicator">
								{multi ? (
									isSelected ? (
										<CheckSquare size={14} />
									) : (
										<Square size={14} />
									)
								) : isSelected ? (
									<Check size={14} />
								) : (
									<span className="anw-genui-choice-radio-dot" />
								)}
							</span>
							<span className="anw-genui-choice-body">
								<span className="anw-genui-choice-head">
									<span className="anw-genui-choice-label">{opt.label}</span>
									{opt.recommended ? <span className="anw-genui-pill is-pass">Recommended</span> : null}
									{opt.badge ? <span className="anw-genui-pill is-neutral">{opt.badge}</span> : null}
								</span>
								{opt.description ? <span className="anw-genui-choice-desc">{opt.description}</span> : null}
							</span>
						</button>
					);
				})}
			</div>

			<div className="anw-genui-choices-foot">
				<Button
					density="compact"
					disabled={pickedItems.length === 0 || sending}
					hierarchy="primary"
					onClick={() => void handleSend()}
					pending={sending}
					type="button"
				>
					{submitLabel ?? (pickedItems.length > 1 ? `Send (${pickedItems.length})` : "Send selection")}
				</Button>
				{host.addToDraft ? (
					<Button
						density="compact"
						disabled={pickedItems.length === 0 || sending}
						hierarchy="secondary"
						onClick={handleDraft}
						type="button"
					>
						Add to draft
					</Button>
				) : null}
			</div>
		</div>
	);
}
