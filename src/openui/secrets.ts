// Blocks GenUI cards from requesting passwords, API keys, tokens, or other secrets in form inputs.
// Secrets belong in Pi Roam's Secrets / Provider settings or environment variables, never in chat transcripts
// or SQLite-persisted card state.

import { getComponentArg } from "./schema-props.ts";
import { findComponentCalls, unquoteLiteral } from "./source-scan.ts";

const SECRET_TEXT_RE =
	/\b(?:password|passwd|passphrase|api[\s_-]?key|apikey|secret[\s_-]?key|private[\s_-]?key|access[\s_-]?key|auth[\s_-]?key|signing[\s_-]?key|encryption[\s_-]?key|ssh[\s_-]?key|master[\s_-]?key|access[\s_-]?token|auth[\s_-]?token|api[\s_-]?token|bearer[\s_-]?token|refresh[\s_-]?token|session[\s_-]?token|oauth[\s_-]?token|personal[\s_-]?access|client[\s_-]?secret|app[\s_-]?secret|webhook[\s_-]?secret|jwt[\s_-]?secret|shared[\s_-]?secret|secret|secrets|credential|credentials|bearer)\b/i;

const SECRET_VAR_RE =
	/(?:^|_|-)(?:password|passwd|passphrase|secret|apikey|api_?key|secret_?key|private_?key|access_?key|auth_?key|ssh_?key|access_?token|auth_?token|api_?token|bearer_?token|refresh_?token|oauth_?token|client_?secret|credential|credentials|token)$/i;

const SAFE_TOKEN_VAR_RE = /(?:max|count|limit|budget|total|input|output|prompt|completion|used)s?_?tokens?$|tokens?$/i;

function splitCamelCase(name: string): string {
	return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
}

/** Returns true if a variable name (with or without leading `$`) looks like a secret field. */
export function isSecretVarName(rawName: string): boolean {
	const name = rawName.startsWith("$") ? rawName.slice(1) : rawName;
	if (!name) return false;
	if (SAFE_TOKEN_VAR_RE.test(name) && !/(?:access|auth|api|bearer|refresh|oauth|session|pat|bot)/i.test(name)) {
		return false;
	}
	if (SECRET_VAR_RE.test(name)) return true;
	return SECRET_TEXT_RE.test(splitCamelCase(name));
}

/** Returns true if a label or placeholder string looks like it asks for a secret. */
export function isSecretLabelText(text: string): boolean {
	const trimmed = text.trim();
	if (!trimmed) return false;
	return SECRET_TEXT_RE.test(trimmed);
}

/**
 * Inspect OpenUI Lang card source for form inputs that appear to collect passwords, API keys,
 * tokens, or other secrets. Returns human-readable rejection messages (empty when safe).
 */
export function findSecretInputs(source: string): string[] {
	const errors: string[] = [];
	const calls = findComponentCalls(source, ["Input", "TextArea"]);

	for (const call of calls) {
		const varArg = getComponentArg(call, "value");
		const label = unquoteLiteral(getComponentArg(call, "label"));
		const inputType = unquoteLiteral(getComponentArg(call, "type"));
		const placeholder = unquoteLiteral(getComponentArg(call, "placeholder"));

		if (inputType?.toLowerCase() === "password") {
			errors.push(
				`Blocked secret input in ${call.name}(${varArg ?? ""}): password fields are not allowed in GenUI cards (card state is persisted and sent in chat). Ask the user to configure credentials in Pi Roam Settings or environment variables instead.`,
			);
			continue;
		}

		if (varArg?.startsWith("$") && isSecretVarName(varArg)) {
			errors.push(
				`Blocked secret input in ${call.name}(${varArg}): variable name looks like a password, API key, or token. Never collect secrets in GenUI cards.`,
			);
			continue;
		}

		if (label && isSecretLabelText(label)) {
			errors.push(
				`Blocked secret input in ${call.name}("${label}"): label asks for a password, API key, or token. Never collect secrets in GenUI cards.`,
			);
			continue;
		}

		if (placeholder && isSecretLabelText(placeholder)) {
			errors.push(
				`Blocked secret input in ${call.name}(${varArg ?? ""}): placeholder asks for a password, API key, or token. Never collect secrets in GenUI cards.`,
			);
		}
	}

	return errors;
}
