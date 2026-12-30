// Server/worker-side OpenUI Lang validator and statement merger using @openuidev/lang-core
// and the generated schema module (zero React or filesystem dependencies).

import { createParser, mergeStatements } from "@openuidev/lang-core";
import { MAX_CARD_CHARS } from "../../contract.ts";
import { OPENUI_SCHEMA } from "../generated/openui-schema.ts";
import { LIVE_QUERY_TOOLS } from "./dev-specs.ts";
import { extractQueryStatements } from "./query-extract.ts";
import { findComponentCalls, findSecretInputs, splitCallArgs } from "./secrets.ts";

const ALLOWED_QUERIES = new Set<string>(LIVE_QUERY_TOOLS);

const PURE_LIST_HELPERS = new Set(["Append", "Prepend", "Concat", "Remove", "RemoveAt", "Toggle", "Update"]);

type SchemaDef = {
	readonly required?: readonly string[];
};

const SCHEMA_DEFS = (OPENUI_SCHEMA as unknown as { readonly $defs?: Record<string, SchemaDef> }).$defs ?? {};

let cachedParser: ReturnType<typeof createParser> | undefined;

function getParser() {
	if (!cachedParser) {
		cachedParser = createParser(OPENUI_SCHEMA);
	}
	return cachedParser;
}

export type ValidationResult =
	| { readonly ok: true; readonly queries: readonly string[]; readonly warnings: readonly string[] }
	| { readonly ok: false; readonly errors: readonly string[] };

/** Extract Query("toolName", ...) tool names from real top-level OpenUI Query statements. */
function extractQueryTools(source: string): string[] {
	return [...new Set(extractQueryStatements(source).map((q) => q.tool))];
}

/** Replace string literal contents with spaces so regex checks never match inside quoted text. */
function stripStringLiterals(source: string): string {
	let out = "";
	let quote: '"' | "'" | null = null;
	let escaped = false;
	for (let i = 0; i < source.length; i++) {
		const ch = source[i]!;
		if (quote) {
			if (escaped) {
				escaped = false;
				out += " ";
			} else if (ch === "\\") {
				escaped = true;
				out += " ";
			} else if (ch === quote) {
				quote = null;
				out += ch;
			} else {
				out += ch === "\n" ? "\n" : " ";
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			out += ch;
			continue;
		}
		out += ch;
	}
	return out;
}

/**
 * Returns true if a parser error is a harmless optional-prop type mismatch or excess-args warning
 * that OpenUI renders gracefully without needing an agent retry turn.
 */
function isHarmlessParserDiagnostic(err: {
	readonly code?: string;
	readonly component?: string;
	readonly path?: string;
}): boolean {
	if (err.code === "excess-args") return true;
	if (err.code === "type-mismatch" && err.component && err.path) {
		const match = /^\/([^/]+)$/.exec(err.path);
		if (match) {
			const field = match[1]!;
			const def = SCHEMA_DEFS[err.component];
			if (def) {
				const required = def.required ?? [];
				return !required.includes(field);
			}
		}
	}
	return false;
}

/** Detect common OpenUI Lang semantic traps that the parser itself does not catch. */
function findSemanticTraps(source: string): string[] {
	const errors: string[] = [];
	const stripped = stripStringLiterals(source);

	// 1. Array concatenation with `+ [...]` (OpenUI `+` does not concatenate arrays).
	if (/(?:\$[A-Za-z_][A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*|\])\s*\+\s*\[/.test(stripped)) {
		errors.push(
			"Array concatenation with `+ [...]` is not supported in OpenUI Lang. Use `@Append(list, item)` or `@Concat(a, b)` inside `@Set($list, ...)` instead.",
		);
	}

	// 2. Reactive `$ident = Query(...)` — Query statements must use plain identifiers.
	if (/^\s*\$[A-Za-z_][A-Za-z0-9_]*\s*=\s*Query\s*\(/m.test(stripped)) {
		errors.push(
			"Query() statements must bind to a plain identifier (e.g. `g = Query(...)`), never a reactive `$var` name.",
		);
	}

	// 3. Bare pure list helpers (`@Append`, `@Toggle`, `@Remove`, etc.) passed directly as an action without `@Set`.
	const actionBearingCalls = findComponentCalls(source, ["Button", "IconButton", "Pressable", "Action"]);
	for (const call of actionBearingCalls) {
		const candidates = call.name === "Action" ? call.args : call.args[1] ? [call.args[1]] : [];
		for (const expr of candidates) {
			// Unwrap Action([...]) array items while respecting nested call arguments.
			const items =
				call.name === "Action" && expr.startsWith("[") && expr.endsWith("]")
					? splitCallArgs(expr.slice(1, -1))
					: [expr.trim()];
			for (const item of items) {
				const bareMatch = /^@([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(item);
				if (bareMatch && PURE_LIST_HELPERS.has(bareMatch[1]!)) {
					const fn = bareMatch[1]!;
					errors.push(
						`Bare \`@${fn}(...)\` in ${call.name} is a pure expression, not a mutating action. Wrap it in \`@Set($var, @${fn}($var, ...))\`.`,
					);
				}
			}
		}
	}

	return errors;
}

/** Validate an OpenUI Lang card source before storing or showing it. */
export function validateCardSource(source: string): ValidationResult {
	const trimmed = source.trim();
	if (trimmed.length === 0) {
		return { ok: false, errors: ["Card source is empty."] };
	}
	if (trimmed.length > MAX_CARD_CHARS) {
		return { ok: false, errors: [`Card source exceeds ${MAX_CARD_CHARS} characters (${trimmed.length}).`] };
	}

	const parser = getParser();
	const parsed = parser.parse(trimmed);
	const errors: string[] = [];
	const warnings: string[] = [];

	if (parsed.root === null) {
		errors.push("Card has no valid `root = ...` statement.");
	}
	for (const err of parsed.meta.errors) {
		const formatted = err.statementId ? `[${err.statementId}] ${err.message}` : err.message;
		if (isHarmlessParserDiagnostic(err)) {
			warnings.push(formatted);
		} else {
			errors.push(formatted);
		}
	}

	errors.push(...findSemanticTraps(trimmed));
	errors.push(...findSecretInputs(trimmed));

	const queries = extractQueryTools(trimmed);
	for (const toolName of queries) {
		if (!ALLOWED_QUERIES.has(toolName)) {
			errors.push(
				`Unsupported Query("${toolName}", ...). Supported live queries: ${LIVE_QUERY_TOOLS.map((n) => `"${n}"`).join(", ")}.`,
			);
		}
	}

	if (errors.length > 0) {
		return { ok: false, errors };
	}
	return { ok: true, queries, warnings };
}

/** Merge partial OpenUI Lang statement updates into an existing card source. */
export { mergeStatements as patchCardSource };
