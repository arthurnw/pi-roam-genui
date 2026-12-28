// SQLite-backed persistence for anw.genui cards, server-synced user state, and pinned cards.
// Uses Node 26's built-in `node:sqlite` (zero native addons, hot-reload safe).

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type StoredCard = {
	readonly id: string;
	readonly sessionId: string;
	readonly conversation: string;
	readonly title: string;
	readonly source: string;
	readonly state: Record<string, unknown>;
	readonly userDirty: boolean;
	readonly pinned: boolean;
	readonly pinOrder: number;
	readonly inlineShown: boolean;
	readonly revision: number;
	readonly createdAt: string;
	readonly updatedAt: string;
};

type CardRow = {
	id: string;
	session_id: string;
	conversation: string;
	title: string;
	source: string;
	state_json: string;
	user_dirty: number;
	pinned: number;
	pin_order: number;
	inline_shown: number;
	revision: number;
	created_at: string;
	updated_at: string;
};

const MIGRATIONS = [
	`CREATE TABLE IF NOT EXISTS genui_cards (
		session_id TEXT NOT NULL,
		id TEXT NOT NULL,
		conversation TEXT NOT NULL DEFAULT '',
		title TEXT NOT NULL DEFAULT '',
		source TEXT NOT NULL,
		state_json TEXT NOT NULL DEFAULT '{}',
		user_dirty INTEGER NOT NULL DEFAULT 0,
		pinned INTEGER NOT NULL DEFAULT 0,
		pin_order INTEGER NOT NULL DEFAULT 0,
		inline_shown INTEGER NOT NULL DEFAULT 1,
		revision INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY (session_id, id)
	)`,
	`CREATE INDEX IF NOT EXISTS idx_genui_cards_session_pinned ON genui_cards (session_id, pinned, pin_order, updated_at)`,
];

function parseState(raw: string): Record<string, unknown> {
	try {
		const parsed = JSON.parse(raw);
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

function rowToCard(row: CardRow): StoredCard {
	return {
		id: row.id,
		sessionId: row.session_id,
		conversation: row.conversation,
		title: row.title,
		source: row.source,
		state: parseState(row.state_json),
		userDirty: row.user_dirty !== 0,
		pinned: row.pinned !== 0,
		pinOrder: row.pin_order,
		inlineShown: row.inline_shown !== 0,
		revision: row.revision,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

export class GenuiStore {
	readonly #db: DatabaseSync;

	constructor(dbPath: string) {
		if (dbPath !== ":memory:") {
			mkdirSync(path.dirname(dbPath), { recursive: true });
		}
		this.#db = new DatabaseSync(dbPath);
		this.#db.exec("PRAGMA journal_mode = WAL;");
		for (const sql of MIGRATIONS) this.#db.exec(sql);
	}

	close(): void {
		this.#db.close();
	}

	getCard(sessionId: string, id: string): StoredCard | null {
		const row = this.#db.prepare("SELECT * FROM genui_cards WHERE session_id = ? AND id = ?").get(sessionId, id) as
			| CardRow
			| undefined;
		return row ? rowToCard(row) : null;
	}

	listCards(sessionId: string, opts?: { pinnedOnly?: boolean }): StoredCard[] {
		const sql = opts?.pinnedOnly
			? "SELECT * FROM genui_cards WHERE session_id = ? AND pinned = 1 ORDER BY pin_order ASC, updated_at DESC"
			: "SELECT * FROM genui_cards WHERE session_id = ? ORDER BY created_at ASC";
		const rows = this.#db.prepare(sql).all(sessionId) as CardRow[];
		return rows.map(rowToCard);
	}

	countPinned(sessionId: string): number {
		const row = this.#db
			.prepare("SELECT COUNT(*) AS cnt FROM genui_cards WHERE session_id = ? AND pinned = 1")
			.get(sessionId) as { cnt: number } | undefined;
		return row?.cnt ?? 0;
	}

	nextCardId(sessionId: string): string {
		const row = this.#db.prepare("SELECT COUNT(*) AS cnt FROM genui_cards WHERE session_id = ?").get(sessionId) as
			| { cnt: number }
			| undefined;
		let n = (row?.cnt ?? 0) + 1;
		while (this.getCard(sessionId, `card-${n}`) !== null) n++;
		return `card-${n}`;
	}

	upsertCard(input: {
		sessionId: string;
		id?: string;
		conversation?: string;
		title?: string;
		source: string;
		state?: Record<string, unknown>;
		pinned?: boolean;
		inlineShown?: boolean;
	}): StoredCard {
		const now = new Date().toISOString();
		const id = input.id?.trim() || this.nextCardId(input.sessionId);
		const existing = this.getCard(input.sessionId, id);

		if (existing) {
			const nextState = input.state ? { ...existing.state, ...input.state } : existing.state;
			const nextPinned = input.pinned ?? existing.pinned;
			const nextInline = input.inlineShown ?? existing.inlineShown;
			const nextTitle = input.title ?? existing.title;
			const nextRev = existing.revision + 1;
			this.#db
				.prepare(
					`UPDATE genui_cards
					 SET title = ?, source = ?, state_json = ?, user_dirty = 0,
					     pinned = ?, inline_shown = ?, revision = ?, updated_at = ?
					 WHERE session_id = ? AND id = ?`,
				)
				.run(
					nextTitle,
					input.source,
					JSON.stringify(nextState),
					nextPinned ? 1 : 0,
					nextInline ? 1 : 0,
					nextRev,
					now,
					input.sessionId,
					id,
				);
			return this.getCard(input.sessionId, id)!;
		}

		const pinned = input.pinned ?? false;
		const pinOrder = pinned ? this.countPinned(input.sessionId) : 0;
		this.#db
			.prepare(
				`INSERT INTO genui_cards
				 (session_id, id, conversation, title, source, state_json, user_dirty, pinned, pin_order, inline_shown, revision, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, ?, ?)`,
			)
			.run(
				input.sessionId,
				id,
				input.conversation ?? "",
				input.title ?? "",
				input.source,
				JSON.stringify(input.state ?? {}),
				pinned ? 1 : 0,
				pinOrder,
				input.inlineShown === false ? 0 : 1,
				now,
				now,
			);
		return this.getCard(input.sessionId, id)!;
	}

	updateCard(input: {
		sessionId: string;
		id: string;
		title?: string;
		source?: string;
		state?: Record<string, unknown>;
		replaceState?: boolean;
		pinned?: boolean;
	}): StoredCard | null {
		const existing = this.getCard(input.sessionId, input.id);
		if (!existing) return null;
		const now = new Date().toISOString();
		const nextState =
			input.state === undefined
				? existing.state
				: input.replaceState
					? input.state
					: { ...existing.state, ...input.state };
		const nextPinned = input.pinned ?? existing.pinned;
		const nextPinOrder = nextPinned && !existing.pinned ? this.countPinned(input.sessionId) : existing.pinOrder;
		this.#db
			.prepare(
				`UPDATE genui_cards
				 SET title = ?, source = ?, state_json = ?, user_dirty = 0,
				     pinned = ?, pin_order = ?, revision = ?, updated_at = ?
				 WHERE session_id = ? AND id = ?`,
			)
			.run(
				input.title ?? existing.title,
				input.source ?? existing.source,
				JSON.stringify(nextState),
				nextPinned ? 1 : 0,
				nextPinOrder,
				existing.revision + 1,
				now,
				input.sessionId,
				input.id,
			);
		return this.getCard(input.sessionId, input.id);
	}

	setUserState(sessionId: string, id: string, state: Record<string, unknown>): StoredCard | null {
		const existing = this.getCard(sessionId, id);
		if (!existing) return null;
		const now = new Date().toISOString();
		const merged = { ...existing.state, ...state };
		this.#db
			.prepare(
				`UPDATE genui_cards
				 SET state_json = ?, user_dirty = 1, revision = ?, updated_at = ?
				 WHERE session_id = ? AND id = ?`,
			)
			.run(JSON.stringify(merged), existing.revision + 1, now, sessionId, id);
		return this.getCard(sessionId, id);
	}

	setPinned(sessionId: string, id: string, pinned: boolean): StoredCard | null {
		const existing = this.getCard(sessionId, id);
		if (!existing) return null;
		const now = new Date().toISOString();
		const nextOrder = pinned && !existing.pinned ? this.countPinned(sessionId) : existing.pinOrder;
		this.#db
			.prepare(
				`UPDATE genui_cards
				 SET pinned = ?, pin_order = ?, revision = ?, updated_at = ?
				 WHERE session_id = ? AND id = ?`,
			)
			.run(pinned ? 1 : 0, nextOrder, existing.revision + 1, now, sessionId, id);
		return this.getCard(sessionId, id);
	}

	markAgentRead(sessionId: string, id?: string): void {
		if (id) {
			this.#db.prepare("UPDATE genui_cards SET user_dirty = 0 WHERE session_id = ? AND id = ?").run(sessionId, id);
		} else {
			this.#db.prepare("UPDATE genui_cards SET user_dirty = 0 WHERE session_id = ?").run(sessionId);
		}
	}

	deleteSession(sessionId: string): void {
		this.#db.prepare("DELETE FROM genui_cards WHERE session_id = ?").run(sessionId);
	}

	/** Compact prompt notice when the user interacted with cards since the agent last read them. */
	formatPendingNotice(sessionId: string): string {
		const dirty = this.listCards(sessionId).filter((c) => c.userDirty);
		if (dirty.length === 0) return "";
		const lines = dirty.slice(0, 5).map((c) => {
			const keys = Object.keys(c.state).slice(0, 6).join(", ");
			const label = c.title ? `${c.id} ("${c.title}")` : c.id;
			return `- ${label}${c.pinned ? " [pinned]" : ""}: updated keys [${keys || "state"}]`;
		});
		return [
			"<genui-user-updates>",
			"The user adjusted interactive state in these GenUI cards (call anw__genui__tools__read if relevant):",
			...lines,
			"</genui-user-updates>",
		].join("\n");
	}
}
