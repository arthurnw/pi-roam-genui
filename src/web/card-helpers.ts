// Pure formatting, URL safety, and state-equality helpers for GenUI card surfaces.

export function formatFormReply(baseMessage: string, formState?: Record<string, unknown>): string {
	if (!formState || Object.keys(formState).length === 0) return baseMessage;
	const lines: string[] = [];
	for (const [key, raw] of Object.entries(formState)) {
		if (key.startsWith("__")) continue;
		const cleanKey = key.startsWith("$") ? key.slice(1) : key;
		if (raw && typeof raw === "object" && "value" in raw) {
			const val = (raw as { value: unknown }).value;
			if (val !== undefined && val !== "" && val !== null) {
				lines.push(`${cleanKey}: ${typeof val === "object" ? JSON.stringify(val) : String(val)}`);
			}
		} else if (raw !== undefined && raw !== "" && raw !== null) {
			lines.push(`${cleanKey}: ${typeof raw === "object" ? JSON.stringify(raw) : String(raw)}`);
		}
	}
	if (lines.length === 0) return baseMessage;
	return `${baseMessage}\n\n${lines.join("\n")}`;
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
