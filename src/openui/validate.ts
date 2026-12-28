// Server/worker-side OpenUI Lang validator and statement merger using @openuidev/lang-core
// and the generated schema module (zero React or filesystem dependencies).

import { createParser, mergeStatements } from "@openuidev/lang-core";
import { MAX_CARD_CHARS } from "../../contract.ts";
import { OPENUI_SCHEMA } from "../generated/openui-schema.ts";
import { extractQueryStatements } from "./alert-expr.ts";
import { LIVE_QUERY_TOOLS } from "./dev-specs.ts";

const ALLOWED_QUERIES = new Set<string>(LIVE_QUERY_TOOLS);

let cachedParser: ReturnType<typeof createParser> | undefined;

function getParser() {
	if (!cachedParser) {
		cachedParser = createParser(OPENUI_SCHEMA);
	}
	return cachedParser;
}

export type ValidationResult =
	| { readonly ok: true; readonly queries: readonly string[] }
	| { readonly ok: false; readonly errors: readonly string[] };

/** Extract Query("toolName", ...) tool names from real top-level OpenUI Query statements. */
function extractQueryTools(source: string): string[] {
	return [...new Set(extractQueryStatements(source).map((q) => q.tool))];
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

	if (parsed.root === null) {
		errors.push("Card has no valid `root = ...` statement.");
	}
	for (const err of parsed.meta.errors) {
		errors.push(err.statementId ? `[${err.statementId}] ${err.message}` : err.message);
	}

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
	return { ok: true, queries };
}

/** Merge partial OpenUI Lang statement updates into an existing card source. */
export function patchCardSource(existing: string, patch: string): string {
	return mergeStatements(existing, patch);
}
