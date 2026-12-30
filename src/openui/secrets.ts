// Blocks GenUI cards from requesting passwords, API keys, tokens, or other secrets in form inputs.
// Secrets belong in Pi Roam's Secrets / Provider settings or environment variables, never in chat transcripts
// or SQLite-persisted card state.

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

/** Split top-level comma-separated arguments inside a call like `Input($k, "API Key", "password")`. */
export function splitCallArgs(argList: string): string[] {
	const args: string[] = [];
	let current = "";
	let depth = 0;
	let quote: '"' | "'" | null = null;
	let escaped = false;

	for (let i = 0; i < argList.length; i++) {
		const ch = argList[i]!;
		if (quote) {
			current += ch;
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
			current += ch;
			continue;
		}
		if (ch === "(" || ch === "[" || ch === "{") {
			depth++;
			current += ch;
			continue;
		}
		if (ch === ")" || ch === "]" || ch === "}") {
			depth = Math.max(0, depth - 1);
			current += ch;
			continue;
		}
		if (ch === "," && depth === 0) {
			args.push(current.trim());
			current = "";
			continue;
		}
		current += ch;
	}
	if (current.trim().length > 0) {
		args.push(current.trim());
	}
	return args;
}

/** Extract a JS string literal value from a single OpenUI arg token, or null if not a string literal. */
export function unquoteLiteral(raw: string | undefined): string | null {
	if (!raw) return null;
	const t = raw.trim();
	if (t.length < 2) return null;
	const q = t[0];
	if ((q !== '"' && q !== "'") || t[t.length - 1] !== q) return null;
	try {
		if (q === '"') return JSON.parse(t) as string;
		return t.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, "\\");
	} catch {
		return t.slice(1, -1);
	}
}

/** Find all matching balanced `ComponentName(...)` call argument strings outside string literals. */
export function findComponentCalls(
	source: string,
	componentNames: readonly string[],
): Array<{ readonly name: string; readonly args: string[] }> {
	const nameSet = new Set(componentNames);
	const results: Array<{ readonly name: string; readonly args: string[] }> = [];
	let i = 0;
	let quote: '"' | "'" | null = null;
	let escaped = false;

	while (i < source.length) {
		const ch = source[i]!;
		if (quote) {
			if (escaped) {
				escaped = false;
			} else if (ch === "\\") {
				escaped = true;
			} else if (ch === quote) {
				quote = null;
			}
			i++;
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			i++;
			continue;
		}
		if (/[A-Za-z_]/.test(ch)) {
			const start = i;
			while (i < source.length && /[A-Za-z0-9_]/.test(source[i]!)) i++;
			const ident = source.slice(start, i);
			let j = i;
			while (j < source.length && (source[j] === " " || source[j] === "\t")) j++;
			if (nameSet.has(ident) && source[j] === "(") {
				let depth = 1;
				let k = j + 1;
				let innerQuote: '"' | "'" | null = null;
				let innerEsc = false;
				while (k < source.length && depth > 0) {
					const c = source[k]!;
					if (innerQuote) {
						if (innerEsc) innerEsc = false;
						else if (c === "\\") innerEsc = true;
						else if (c === innerQuote) innerQuote = null;
					} else if (c === '"' || c === "'") {
						innerQuote = c;
					} else if (c === "(") {
						depth++;
					} else if (c === ")") {
						depth--;
					}
					k++;
				}
				const argSlice = source.slice(j + 1, Math.max(j + 1, k - 1));
				results.push({ name: ident, args: splitCallArgs(argSlice) });
				// Advance past `(` (not past `)`) so nested calls like `Action([...])` inside `Button(...)` are also visited.
				i = j + 1;
				continue;
			}
			continue;
		}
		i++;
	}
	return results;
}

/**
 * Inspect OpenUI Lang card source for form inputs that appear to collect passwords, API keys,
 * tokens, or other secrets. Returns human-readable rejection messages (empty when safe).
 */
export function findSecretInputs(source: string): string[] {
	const errors: string[] = [];
	const calls = findComponentCalls(source, ["Input", "TextArea"]);

	for (const call of calls) {
		const [varArg, labelArg, thirdArg, fourthArg] = call.args;
		const label = unquoteLiteral(labelArg);
		const typeOrPlaceholder = unquoteLiteral(thirdArg);
		const placeholder = call.name === "Input" ? unquoteLiteral(fourthArg) : typeOrPlaceholder;

		if (call.name === "Input" && typeOrPlaceholder?.toLowerCase() === "password") {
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
