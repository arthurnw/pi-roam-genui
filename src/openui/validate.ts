// Server/worker-side OpenUI Lang validator and statement merger using @openuidev/lang-core
// and the generated JSON schema (zero React dependencies).

import { readFileSync } from "node:fs";
import { createParser, type LibraryJSONSchema, mergeStatements } from "@openuidev/lang-core";
import { LIVE_QUERY_TOOLS } from "./dev-specs.ts";

const SCHEMA_URL = new URL("../generated/openui-schema.json", import.meta.url);
const MAX_CARD_CHARS = 60_000;
const ALLOWED_QUERIES = new Set<string>(LIVE_QUERY_TOOLS);

let cachedParser: ReturnType<typeof createParser> | undefined;

function getParser() {
	if (!cachedParser) {
		const raw = readFileSync(SCHEMA_URL, "utf8");
		const schema = JSON.parse(raw) as LibraryJSONSchema;
		cachedParser = createParser(schema);
	}
	return cachedParser;
}

export type ValidationResult =
	| { readonly ok: true; readonly queries: readonly string[] }
	| { readonly ok: false; readonly errors: readonly string[] };

/** Extract Query("toolName", ...) tool names referenced in an OpenUI Lang program. */
function extractQueryTools(source: string): string[] {
	const found: string[] = [];
	const re = /\bQuery\(\s*["']([^"']+)["']/g;
	for (const match of source.matchAll(re)) {
		if (match[1]) found.push(match[1]);
	}
	return [...new Set(found)];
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
