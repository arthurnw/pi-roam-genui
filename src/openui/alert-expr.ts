// Safe, zero-eval expression parser & evaluator for pinned card `alertWhen` conditions,
// plus a statement-level OpenUI Query(...) extractor that ignores strings inside props.

import { MAX_ALERT_EXPR_CHARS } from "../../contract.ts";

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

// ---------------------------------------------------------------------------
// Safe recursive-descent boolean/comparison expression evaluator
// Grammar:
//   expr       -> orExpr
//   orExpr     -> andExpr ( '||' andExpr )*
//   andExpr    -> cmpExpr ( '&&' cmpExpr )*
//   cmpExpr    -> unary ( ('==' | '!=' | '>=' | '<=' | '>' | '<' | 'contains') unary )?
//   unary      -> '!' unary | primary
//   primary    -> '(' expr ')' | literal | path
//   path       -> ident ( '.' ident | '[' number ']' )*
// ---------------------------------------------------------------------------

type Token =
	| { kind: "op"; value: string }
	| { kind: "punct"; value: "(" | ")" | "." | "[" | "]" }
	| { kind: "str"; value: string }
	| { kind: "num"; value: number }
	| { kind: "ident"; value: string };

const FORBIDDEN_PROPS = new Set(["__proto__", "prototype", "constructor"]);

function tokenize(expr: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < expr.length) {
		const ch = expr[i]!;
		if (/\s/.test(ch)) {
			i++;
			continue;
		}
		const two = expr.slice(i, i + 2);
		if (two === "==" || two === "!=" || two === ">=" || two === "<=" || two === "&&" || two === "||") {
			tokens.push({ kind: "op", value: two });
			i += 2;
			continue;
		}
		if (ch === ">" || ch === "<" || ch === "!") {
			tokens.push({ kind: "op", value: ch });
			i++;
			continue;
		}
		if (ch === "(" || ch === ")" || ch === "." || ch === "[" || ch === "]") {
			tokens.push({ kind: "punct", value: ch });
			i++;
			continue;
		}
		if (ch === '"' || ch === "'") {
			const quote = ch;
			let val = "";
			i++;
			let closed = false;
			while (i < expr.length) {
				const c = expr[i]!;
				if (c === "\\" && i + 1 < expr.length) {
					const next = expr[i + 1]!;
					val += next === "n" ? "\n" : next === "t" ? "\t" : next;
					i += 2;
					continue;
				}
				if (c === quote) {
					i++;
					closed = true;
					break;
				}
				val += c;
				i++;
			}
			if (!closed) throw new Error("Unterminated string literal in alertWhen.");
			tokens.push({ kind: "str", value: val });
			continue;
		}
		if (/\d/.test(ch) || (ch === "-" && /\d/.test(expr[i + 1] ?? ""))) {
			let j = i + (ch === "-" ? 1 : 0);
			let seenDot = false;
			while (j < expr.length) {
				const c = expr[j]!;
				if (/\d/.test(c)) j++;
				else if (c === "." && !seenDot) {
					seenDot = true;
					j++;
				} else break;
			}
			tokens.push({ kind: "num", value: Number(expr.slice(i, j)) });
			i = j;
			continue;
		}
		if (/[A-Za-z_$]/.test(ch)) {
			let j = i + 1;
			while (j < expr.length && /[A-Za-z0-9_$]/.test(expr[j]!)) j++;
			const word = expr.slice(i, j);
			if (word === "contains") tokens.push({ kind: "op", value: "contains" });
			else tokens.push({ kind: "ident", value: word });
			i = j;
			continue;
		}
		throw new Error(`Unexpected character "${ch}" at position ${i} in alertWhen.`);
	}
	return tokens;
}

type ExprNode =
	| { type: "lit"; value: unknown }
	| { type: "path"; root: string; steps: (string | number)[] }
	| { type: "not"; arg: ExprNode }
	| { type: "bin"; op: string; left: ExprNode; right: ExprNode };

function parseExpression(input: string): ExprNode {
	const tokens = tokenize(input);
	if (tokens.length === 0) throw new Error("alertWhen expression is empty.");
	let pos = 0;
	const peek = () => tokens[pos];
	const next = () => tokens[pos++];

	function parseOr(): ExprNode {
		let left = parseAnd();
		while (peek()?.kind === "op" && peek()?.value === "||") {
			next();
			left = { type: "bin", op: "||", left, right: parseAnd() };
		}
		return left;
	}

	function parseAnd(): ExprNode {
		let left = parseCmp();
		while (peek()?.kind === "op" && peek()?.value === "&&") {
			next();
			left = { type: "bin", op: "&&", left, right: parseCmp() };
		}
		return left;
	}

	function parseCmp(): ExprNode {
		const left = parseUnary();
		const tok = peek();
		if (
			tok?.kind === "op" &&
			(tok.value === "==" ||
				tok.value === "!=" ||
				tok.value === ">" ||
				tok.value === ">=" ||
				tok.value === "<" ||
				tok.value === "<=" ||
				tok.value === "contains")
		) {
			next();
			return { type: "bin", op: tok.value, left, right: parseUnary() };
		}
		return left;
	}

	function parseUnary(): ExprNode {
		if (peek()?.kind === "op" && peek()?.value === "!") {
			next();
			return { type: "not", arg: parseUnary() };
		}
		return parsePrimary();
	}

	function parsePrimary(): ExprNode {
		const tok = next();
		if (!tok) throw new Error("Unexpected end of alertWhen expression.");
		if (tok.kind === "punct" && tok.value === "(") {
			const inner = parseOr();
			const close = next();
			if (close?.kind !== "punct" || close.value !== ")") {
				throw new Error("Missing closing ')' in alertWhen.");
			}
			return inner;
		}
		if (tok.kind === "str" || tok.kind === "num") {
			return { type: "lit", value: tok.value };
		}
		if (tok.kind === "ident") {
			if (tok.value === "true") return { type: "lit", value: true };
			if (tok.value === "false") return { type: "lit", value: false };
			if (tok.value === "null") return { type: "lit", value: null };
			const steps: (string | number)[] = [];
			while (true) {
				const p = peek();
				if (p?.kind === "punct" && p.value === ".") {
					next();
					const field = next();
					if (field?.kind !== "ident") throw new Error("Expected property name after '.' in alertWhen.");
					if (FORBIDDEN_PROPS.has(field.value)) {
						throw new Error(`Disallowed property "${field.value}" in alertWhen.`);
					}
					steps.push(field.value);
				} else if (p?.kind === "punct" && p.value === "[") {
					next();
					const idx = next();
					if (idx?.kind !== "num" && idx?.kind !== "str") {
						throw new Error("Expected index number or string inside '[...]' in alertWhen.");
					}
					const close = next();
					if (close?.kind !== "punct" || close.value !== "]") {
						throw new Error("Missing closing ']' in alertWhen.");
					}
					if (typeof idx.value === "string" && FORBIDDEN_PROPS.has(idx.value)) {
						throw new Error(`Disallowed property "${idx.value}" in alertWhen.`);
					}
					steps.push(idx.value);
				} else {
					break;
				}
			}
			return { type: "path", root: tok.value, steps };
		}
		throw new Error(`Unexpected token "${String(tok.value)}" in alertWhen.`);
	}

	const ast = parseOr();
	if (pos < tokens.length) {
		throw new Error(`Unexpected trailing token "${String(tokens[pos]?.value)}" in alertWhen.`);
	}
	return ast;
}

function evalNode(node: ExprNode, scope: Record<string, unknown>): unknown {
	switch (node.type) {
		case "lit":
			return node.value;
		case "path": {
			let cur: unknown = Object.hasOwn(scope, node.root) ? scope[node.root] : undefined;
			for (const step of node.steps) {
				if (cur === null || cur === undefined) return undefined;
				if (typeof step === "number") {
					cur = Array.isArray(cur) ? cur[step] : undefined;
				} else if (step === "length" && (Array.isArray(cur) || typeof cur === "string")) {
					cur = cur.length;
				} else if (typeof cur === "object" && Object.hasOwn(cur, step)) {
					cur = (cur as Record<string, unknown>)[step];
				} else {
					return undefined;
				}
			}
			return cur;
		}
		case "not":
			return !evalNode(node.arg, scope);
		case "bin": {
			if (node.op === "&&") return Boolean(evalNode(node.left, scope)) && Boolean(evalNode(node.right, scope));
			if (node.op === "||") return Boolean(evalNode(node.left, scope)) || Boolean(evalNode(node.right, scope));
			const l = evalNode(node.left, scope);
			const r = evalNode(node.right, scope);
			switch (node.op) {
				case "==":
					return l === r;
				case "!=":
					return l !== r;
				case ">":
					return typeof l === "number" && typeof r === "number" && l > r;
				case ">=":
					return typeof l === "number" && typeof r === "number" && l >= r;
				case "<":
					return typeof l === "number" && typeof r === "number" && l < r;
				case "<=":
					return typeof l === "number" && typeof r === "number" && l <= r;
				case "contains":
					if (typeof l === "string" && typeof r === "string") return l.includes(r);
					if (Array.isArray(l)) return l.includes(r);
					return false;
				default:
					return false;
			}
		}
	}
}

/** Validate `alertWhen` syntax at card creation/update time (throws nothing; returns error string or null). */
export function validateAlertExpression(expr: string): string | null {
	const trimmed = expr.trim();
	if (!trimmed) return null;
	if (trimmed.length > MAX_ALERT_EXPR_CHARS) {
		return `alertWhen expression must be at most ${MAX_ALERT_EXPR_CHARS} characters.`;
	}
	try {
		parseExpression(trimmed);
		return null;
	} catch (err) {
		return err instanceof Error ? err.message : String(err);
	}
}

/** Evaluate a validated `alertWhen` expression against live query results + card state. */
export function evaluateAlertExpression(expr: string, scope: Record<string, unknown>): boolean {
	const trimmed = expr.trim();
	if (!trimmed) return false;
	const ast = parseExpression(trimmed);
	return Boolean(evalNode(ast, scope));
}
