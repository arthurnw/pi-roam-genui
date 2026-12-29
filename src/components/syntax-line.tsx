// Shared Shiki token renderer powered by Pi Roam's built-in `useCodeColors`.

import type { CodeToken } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";

export { languageFromPath } from "../openui/language.ts";

/** Render one line of Shiki tokens (falling back to plain text while the grammar loads). */
export function renderSyntaxTokens(tokens: readonly CodeToken[] | undefined, fallback: string): ReactNode {
	if (!tokens || tokens.length === 0) return fallback;
	let offset = 0;
	return tokens.map((tok) => {
		const key = `${offset}:${tok.content.length}`;
		offset += tok.content.length;
		return tok.color ? (
			<span key={key} style={{ color: tok.color }}>
				{tok.content}
			</span>
		) : (
			<span key={key}>{tok.content}</span>
		);
	});
}
