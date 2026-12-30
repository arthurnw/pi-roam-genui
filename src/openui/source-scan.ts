// Shared lightweight OpenUI Lang source lexer utilities:
// - top-level comma-separated argument splitting (tracking (), [], {} and quotes)
// - string literal unquoting and stripping
// - balanced ComponentName(...) call scanning outside string literals

export type ComponentCall = {
	readonly name: string;
	readonly args: readonly string[];
};

/** Split top-level comma-separated arguments inside a call or collection literal. */
export function splitTopLevelArgs(input: string): string[] {
	const parts: string[] = [];
	let depthParen = 0;
	let depthBrace = 0;
	let depthBracket = 0;
	let quote: '"' | "'" | null = null;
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
			depthParen = Math.max(0, depthParen - 1);
		} else if (ch === "{") {
			depthBrace++;
		} else if (ch === "}") {
			depthBrace = Math.max(0, depthBrace - 1);
		} else if (ch === "[") {
			depthBracket++;
		} else if (ch === "]") {
			depthBracket = Math.max(0, depthBracket - 1);
		} else if (ch === "," && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
			parts.push(input.slice(start, i).trim());
			start = i + 1;
		}
	}
	const tail = input.slice(start).trim();
	if (tail.length > 0) parts.push(tail);
	return parts;
}

/** Find the index of the first `:` outside string literals, or -1 if none. */
export function findTopLevelColon(input: string): number {
	let quote: '"' | "'" | null = null;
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

/** Replace string literal contents with spaces so regex checks never match inside quoted text. */
export function stripStringLiterals(source: string): string {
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

/** Find all matching balanced `ComponentName(...)` calls outside string literals. */
export function findComponentCalls(source: string, componentNames: readonly string[]): ComponentCall[] {
	const nameSet = new Set(componentNames);
	const results: ComponentCall[] = [];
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
				results.push({ name: ident, args: splitTopLevelArgs(argSlice) });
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
