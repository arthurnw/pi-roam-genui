// Statement-level OpenUI Query(...) extractor that ignores quoted mentions inside props.

import { findTopLevelColon, splitTopLevelArgs, unquoteLiteral } from "./source-scan.ts";

export type ExtractedQuery = {
	readonly ident: string;
	readonly tool: string;
	readonly args: Record<string, unknown>;
	readonly refreshIntervalSec?: number;
};

/**
 * Extract top-level OpenUI Lang `ident = Query("tool", argsObj?, defaultsObj?, interval?)` statements.
 * Only matches actual statement bindings at the start of a line (never "Query(...)" inside string literals).
 */
export function extractQueryStatements(source: string): ExtractedQuery[] {
	const results: ExtractedQuery[] = [];
	const lineRe = /^\s*([A-Za-z_]\w*)\s*=\s*Query\((.*)\)\s*$/gm;

	for (const match of source.matchAll(lineRe)) {
		const ident = match[1];
		const inner = match[2];
		if (!ident || !inner) continue;
		const parsedArgs = splitTopLevelArgs(inner);
		if (parsedArgs.length === 0) continue;

		const tool = parseLiteral(parsedArgs[0]!);
		if (typeof tool !== "string" || !tool) continue;

		let args: Record<string, unknown> = {};
		if (parsedArgs[1]) {
			const val = parseLiteral(parsedArgs[1]);
			if (val && typeof val === "object" && !Array.isArray(val)) {
				args = val as Record<string, unknown>;
			}
		}

		let refreshIntervalSec: number | undefined;
		if (parsedArgs[3]) {
			const iv = parseLiteral(parsedArgs[3]);
			if (typeof iv === "number" && Number.isFinite(iv) && iv > 0) {
				refreshIntervalSec = iv;
			}
		}

		results.push({ ident, tool, args, ...(refreshIntervalSec ? { refreshIntervalSec } : {}) });
	}
	return results;
}

/** Parse a safe JS-like literal (string, number, boolean, null, object with unquoted keys, array). */
function parseLiteral(raw: string): unknown {
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	if (trimmed === "true") return true;
	if (trimmed === "false") return false;
	if (trimmed === "null") return null;
	if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
	const strVal = unquoteLiteral(trimmed);
	if (strVal !== null) return strVal;
	if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
		const body = trimmed.slice(1, -1).trim();
		if (!body) return {};
		const out: Record<string, unknown> = {};
		for (const entry of splitTopLevelArgs(body)) {
			const colonIdx = findTopLevelColon(entry);
			if (colonIdx === -1) continue;
			const rawKey = entry.slice(0, colonIdx).trim();
			const rawVal = entry.slice(colonIdx + 1).trim();
			const key = unquoteLiteral(rawKey) ?? rawKey;
			out[key] = parseLiteral(rawVal);
		}
		return out;
	}
	if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
		const body = trimmed.slice(1, -1).trim();
		if (!body) return [];
		return splitTopLevelArgs(body).map(parseLiteral);
	}
	return undefined;
}
