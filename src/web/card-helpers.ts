// Pure formatting, field-label extraction, slash-escape, URL safety, and state-equality helpers for GenUI cards.

import { getComponentArg } from "../openui/schema-props.ts";
import { findComponentCalls, unquoteLiteral } from "../openui/source-scan.ts";

/** OpenUI form input components whose positional `label` argument is derived from OPENUI_SCHEMA. */
const INPUT_COMPONENTS = [
	"Input",
	"TextArea",
	"Checkbox",
	"DatePicker",
	"Select",
	"RadioGroup",
	"Slider",
	"SegmentedControl",
] as const;

/**
 * Extract a map of `varName` (without leading `$`) -> human field label from OpenUI Lang card source,
 * so form replies read e.g. `Target branch: main` instead of raw `$targetBranch: main`.
 */
export function extractFieldLabels(source: string): Record<string, string> {
	const labels: Record<string, string> = {};
	const calls = findComponentCalls(source, INPUT_COMPONENTS);
	for (const call of calls) {
		const varArg = (getComponentArg(call, "value") ?? getComponentArg(call, "checked"))?.trim();
		if (!varArg || !varArg.startsWith("$")) continue;
		const label = unquoteLiteral(getComponentArg(call, "label"));
		if (label?.trim()) {
			labels[varArg.slice(1)] = label.trim();
		}
	}
	return labels;
}

/**
 * Prevent card replies starting with `/` from accidentally triggering Pi Roam slash commands
 * by quoting the leading slash line cleanly.
 */
export function escapeLeadingSlash(text: string): string {
	const trimmedStart = text.trimStart();
	if (!trimmedStart.startsWith("/")) return text;
	return `> ${trimmedStart}`;
}

export function formatFormReply(
	baseMessage: string,
	formState?: Record<string, unknown>,
	fieldLabels?: Readonly<Record<string, string>>,
): string {
	const safeBase = escapeLeadingSlash(baseMessage);
	if (!formState || Object.keys(formState).length === 0) return safeBase;
	const lines: string[] = [];
	for (const [key, raw] of Object.entries(formState)) {
		if (key.startsWith("__")) continue;
		const cleanKey = key.startsWith("$") ? key.slice(1) : key;
		const label = fieldLabels?.[cleanKey] ?? cleanKey;
		if (raw && typeof raw === "object" && "value" in raw) {
			const val = (raw as { value: unknown }).value;
			if (val !== undefined && val !== "" && val !== null) {
				lines.push(`${label}: ${typeof val === "object" ? JSON.stringify(val) : String(val)}`);
			}
		} else if (raw !== undefined && raw !== "" && raw !== null) {
			lines.push(`${label}: ${typeof raw === "object" ? JSON.stringify(raw) : String(raw)}`);
		}
	}
	if (lines.length === 0) return safeBase;
	return `${safeBase}\n\n${lines.join("\n")}`;
}

export function safeWebUrl(raw: unknown): string | undefined {
	if (typeof raw !== "string") return undefined;
	try {
		const url = new URL(raw);
		return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
	} catch {
		return undefined;
	}
}

/** Deterministic shallow/deep equality check for persisted card state objects so self-echoes don't remount Renderer. */
export function statesEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
	const aKeys = Object.keys(a).sort();
	const bKeys = Object.keys(b).sort();
	if (aKeys.length !== bKeys.length) return false;
	for (let i = 0; i < aKeys.length; i++) {
		const k = aKeys[i]!;
		if (k !== bKeys[i]) return false;
		if (a[k] === b[k]) continue;
		try {
			if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return false;
		} catch {
			return false;
		}
	}
	return true;
}
