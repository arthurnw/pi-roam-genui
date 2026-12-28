// Statement-level OpenUI Query(...) extractor that ignores quoted mentions inside props.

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

function splitTopLevelArgs(input: string): string[] {
	const parts: string[] = [];
	let depthParen = 0;
	let depthBrace = 0;
	let depthBracket = 0;
	let quote: string | null = null;
	let escaped = false;
	let start = 0;

	for (let i = 0; i < input.length; i++) {
		const ch = input[i]!;
		if (quote) {
			if (escaped) {
				escaped = false;
			} else if (ch === "\\") {
				escaped = true;
			} else if (ch === quote) {
				quote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
		} else if (ch === "(") {
			depthParen++;
		} else if (ch === ")") {
			depthParen--;
		} else if (ch === "{") {
			depthBrace++;
		} else if (ch === "}") {
			depthBrace--;
		} else if (ch === "[") {
			depthBracket++;
		} else if (ch === "]") {
			depthBracket--;
		} else if (ch === "," && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
			parts.push(input.slice(start, i).trim());
			start = i + 1;
		}
	}
	const tail = input.slice(start).trim();
	if (tail) parts.push(tail);
	return parts;
}

/** Parse a safe JS-like literal (string, number, boolean, null, object with unquoted keys, array). */
function parseLiteral(raw: string): unknown {
	const trimmed = raw.trim();
	if (!trimmed) return undefined;
	if (trimmed === "true") return true;
	if (trimmed === "false") return false;
	if (trimmed === "null") return null;
	if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
	if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
		try {
			const normalized = trimmed.startsWith("'")
				? `"${trimmed.slice(1, -1).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
				: trimmed;
			return JSON.parse(normalized);
		} catch {
			return trimmed.slice(1, -1);
		}
	}
	if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
		const body = trimmed.slice(1, -1).trim();
		if (!body) return {};
		const out: Record<string, unknown> = {};
		for (const entry of splitTopLevelArgs(body)) {
			const colonIdx = findTopLevelColon(entry);
			if (colonIdx === -1) continue;
			const rawKey = entry.slice(0, colonIdx).trim();
			const rawVal = entry.slice(colonIdx + 1).trim();
			const key =
				(rawKey.startsWith('"') && rawKey.endsWith('"')) || (rawKey.startsWith("'") && rawKey.endsWith("'"))
					? String(parseLiteral(rawKey))
					: rawKey;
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

function findTopLevelColon(input: string): number {
	let quote: string | null = null;
	let escaped = false;
	for (let i = 0; i < input.length; i++) {
		const ch = input[i]!;
		if (quote) {
			if (escaped) escaped = false;
			else if (ch === "\\") escaped = true;
			else if (ch === quote) quote = null;
			continue;
		}
		if (ch === '"' || ch === "'") quote = ch;
		else if (ch === ":") return i;
	}
	return -1;
}
