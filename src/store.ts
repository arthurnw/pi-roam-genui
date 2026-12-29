// SQLite-backed persistence for anw.genui cards, server-synced user state, pinned cards, and pinned card alerts.
// Uses Node 26's built-in `node:sqlite` (zero native addons, hot-reload safe).

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	type CardAlert,
	DEFAULT_ALERT_INTERVAL_SEC,
	MAX_ALERT_INTERVAL_SEC,
	MIN_ALERT_INTERVAL_SEC,
	type StoredCard,
} from "../contract.ts";

export type { CardAlert, StoredCard };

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
	alert_when: string;
	alert_message: string;
	alert_interval_sec: number;
	alert_active: number;
	alert_acked: number;
	alert_fired_at: string | null;
	alert_last_error: string | null;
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
		alert_when TEXT NOT NULL DEFAULT '',
		alert_message TEXT NOT NULL DEFAULT '',
		alert_interval_sec INTEGER NOT NULL DEFAULT 15,
		alert_active INTEGER NOT NULL DEFAULT 0,
		alert_acked INTEGER NOT NULL DEFAULT 0,
		alert_fired_at TEXT,
		alert_last_error TEXT,
		revision INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY (session_id, id)
	)`,
	`CREATE INDEX IF NOT EXISTS idx_genui_cards_session_pinned ON genui_cards (session_id, pinned, pin_order, updated_at)`,
];

const EXTRA_COLUMNS: readonly (readonly [name: string, ddl: string])[] = [
	["alert_when", "TEXT NOT NULL DEFAULT ''"],
	["alert_message", "TEXT NOT NULL DEFAULT ''"],
	["alert_interval_sec", "INTEGER NOT NULL DEFAULT 15"],
	["alert_active", "INTEGER NOT NULL DEFAULT 0"],
	["alert_acked", "INTEGER NOT NULL DEFAULT 0"],
	["alert_fired_at", "TEXT"],
	["alert_last_error", "TEXT"],
];

function clampInterval(sec: number | undefined): number {
	if (typeof sec !== "number" || !Number.isFinite(sec)) return DEFAULT_ALERT_INTERVAL_SEC;
	return Math.max(MIN_ALERT_INTERVAL_SEC, Math.min(MAX_ALERT_INTERVAL_SEC, Math.round(sec)));
}

type AlertUpdateInput = {
	alertWhen?: string;
	alertMessage?: string;
	alertIntervalSec?: number;
};

function resolveAlertUpdate(existing: CardAlert | null, input: AlertUpdateInput) {
	const when = input.alertWhen !== undefined ? input.alertWhen.trim() : (existing?.when ?? "");
	const message = input.alertMessage !== undefined ? input.alertMessage.trim() : (existing?.message ?? "");
	const intervalSec =
		input.alertIntervalSec !== undefined
			? clampInterval(input.alertIntervalSec)
			: (existing?.intervalSec ?? DEFAULT_ALERT_INTERVAL_SEC);
	const reset = !when || (input.alertWhen !== undefined && when !== (existing?.when ?? ""));
	return {
		when,
		message,
		intervalSec,
		active: reset ? 0 : existing?.active ? 1 : 0,
		acked: reset ? 0 : existing?.acked ? 1 : 0,
		firedAt: reset ? null : (existing?.firedAt ?? null),
		lastError: reset ? null : (existing?.lastError ?? null),
	};
}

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
	const when = row.alert_when?.trim() ?? "";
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
		alert: when
			? {
					when,
					message: row.alert_message || "",
					intervalSec: clampInterval(row.alert_interval_sec),
					active: row.alert_active !== 0,
					acked: row.alert_acked !== 0,
					firedAt: row.alert_fired_at ?? null,
					lastError: row.alert_last_error ?? null,
				}
			: null,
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
		this.#ensureColumns();
	}

	#ensureColumns(): void {
		const cols = this.#db.prepare("PRAGMA table_info(genui_cards)").all() as { name: string }[];
		const existing = new Set(cols.map((c) => c.name));
		for (const [name, ddl] of EXTRA_COLUMNS) {
			if (!existing.has(name)) {
				this.#db.exec(`ALTER TABLE genui_cards ADD COLUMN ${name} ${ddl}`);
			}
		}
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

	/** Count of pinned cards with an active, unacknowledged alert. */
	countActiveAlerts(sessionId: string): number {
		const row = this.#db
			.prepare(
				"SELECT COUNT(*) AS cnt FROM genui_cards WHERE session_id = ? AND pinned = 1 AND alert_when != '' AND alert_active = 1 AND alert_acked = 0",
			)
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

	#applyCardUpdate(
		existing: StoredCard,
		input: {
			title?: string;
			source?: string;
			state?: Record<string, unknown>;
			replaceState?: boolean;
			pinned?: boolean;
			inlineShown?: boolean;
			alertWhen?: string;
			alertMessage?: string;
			alertIntervalSec?: number;
		},
	): StoredCard {
		const now = new Date().toISOString();
		const nextState =
			input.state === undefined
				? existing.state
				: input.replaceState
					? input.state
					: { ...existing.state, ...input.state };
		const nextPinned = input.pinned ?? existing.pinned;
		const nextPinOrder = nextPinned && !existing.pinned ? this.countPinned(existing.sessionId) : existing.pinOrder;
		const nextInline = input.inlineShown ?? existing.inlineShown;
		const alert = resolveAlertUpdate(existing.alert, input);

		this.#db
			.prepare(
				`UPDATE genui_cards
				 SET title = ?, source = ?, state_json = ?, user_dirty = 0,
				     pinned = ?, pin_order = ?, inline_shown = ?,
				     alert_when = ?, alert_message = ?, alert_interval_sec = ?,
				     alert_active = ?, alert_acked = ?, alert_fired_at = ?, alert_last_error = ?,
				     revision = ?, updated_at = ?
				 WHERE session_id = ? AND id = ?`,
			)
			.run(
				input.title ?? existing.title,
				input.source ?? existing.source,
				JSON.stringify(nextState),
				nextPinned ? 1 : 0,
				nextPinOrder,
				nextInline ? 1 : 0,
				alert.when,
				alert.message,
				alert.intervalSec,
				alert.active,
				alert.acked,
				alert.firedAt,
				alert.lastError,
				existing.revision + 1,
				now,
				existing.sessionId,
				existing.id,
			);
		return this.getCard(existing.sessionId, existing.id)!;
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
		alertWhen?: string;
		alertMessage?: string;
		alertIntervalSec?: number;
	}): StoredCard {
		const id = input.id?.trim() || this.nextCardId(input.sessionId);
		const existing = this.getCard(input.sessionId, id);
		if (existing) {
			return this.#applyCardUpdate(existing, input);
		}

		const now = new Date().toISOString();
		const pinned = input.pinned ?? false;
		const pinOrder = pinned ? this.countPinned(input.sessionId) : 0;
		const alertWhen = input.alertWhen?.trim() ?? "";
		const alertMsg = input.alertMessage?.trim() ?? "";
		const alertInt = clampInterval(input.alertIntervalSec);

		this.#db
			.prepare(
				`INSERT INTO genui_cards
				 (session_id, id, conversation, title, source, state_json, user_dirty, pinned, pin_order, inline_shown,
				  alert_when, alert_message, alert_interval_sec, alert_active, alert_acked, alert_fired_at,
				  revision, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 0, 0, NULL, 1, ?, ?)`,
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
				alertWhen,
				alertMsg,
				alertInt,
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
		alertWhen?: string;
		alertMessage?: string;
		alertIntervalSec?: number;
	}): StoredCard | null {
		const existing = this.getCard(input.sessionId, input.id);
		if (!existing) return null;
		return this.#applyCardUpdate(existing, input);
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

	reorderPinned(sessionId: string, orderedIds: readonly string[]): StoredCard[] {
		const current = this.listCards(sessionId, { pinnedOnly: true });
		if (current.length === 0) return [];
		const currentIds = new Set(current.map((c) => c.id));
		const nextOrder: string[] = [];
		const seen = new Set<string>();
		for (const id of orderedIds) {
			if (currentIds.has(id) && !seen.has(id)) {
				seen.add(id);
				nextOrder.push(id);
			}
		}
		for (const card of current) {
			if (!seen.has(card.id)) nextOrder.push(card.id);
		}
		const now = new Date().toISOString();
		const stmt = this.#db.prepare(
			"UPDATE genui_cards SET pin_order = ?, updated_at = ? WHERE session_id = ? AND id = ? AND pinned = 1",
		);
		for (let i = 0; i < nextOrder.length; i++) {
			stmt.run(i, now, sessionId, nextOrder[i]!);
		}
		return this.listCards(sessionId, { pinnedOnly: true });
	}

	/**
	 * Edge-triggered alert state update:
	 * - false -> true: fires alert (active = true, acked = false, firedAt = now)
	 * - true -> true: no-op (respects existing acked state so dismissed alerts don't re-fire)
	 * - true -> false: clears active & acked so future false -> true will fire again
	 */
	reportAlertState(
		sessionId: string,
		id: string,
		matched: boolean,
		lastError?: string | null,
	): { card: StoredCard; changed: boolean } | null {
		const existing = this.getCard(sessionId, id);
		if (!existing || !existing.alert) return null;
		const now = new Date().toISOString();

		// Transient error: keep active/acked untouched, only record diagnostic if changed.
		if (lastError) {
			if (existing.alert.lastError === lastError) return { card: existing, changed: false };
			this.#db
				.prepare("UPDATE genui_cards SET alert_last_error = ?, updated_at = ? WHERE session_id = ? AND id = ?")
				.run(lastError, now, sessionId, id);
			return { card: this.getCard(sessionId, id)!, changed: false };
		}

		const prevActive = existing.alert.active;
		if (prevActive === matched) {
			if (existing.alert.lastError !== null) {
				this.#db
					.prepare(
						"UPDATE genui_cards SET alert_last_error = NULL, updated_at = ? WHERE session_id = ? AND id = ?",
					)
					.run(now, sessionId, id);
				return { card: this.getCard(sessionId, id)!, changed: false };
			}
			return { card: existing, changed: false };
		}
		if (matched) {
			this.#db
				.prepare(
					`UPDATE genui_cards
					 SET alert_active = 1, alert_acked = 0, alert_fired_at = ?, alert_last_error = NULL, revision = ?, updated_at = ?
					 WHERE session_id = ? AND id = ?`,
				)
				.run(now, existing.revision + 1, now, sessionId, id);
		} else {
			this.#db
				.prepare(
					`UPDATE genui_cards
					 SET alert_active = 0, alert_acked = 0, alert_fired_at = NULL, alert_last_error = NULL, revision = ?, updated_at = ?
					 WHERE session_id = ? AND id = ?`,
				)
				.run(existing.revision + 1, now, sessionId, id);
		}
		return { card: this.getCard(sessionId, id)!, changed: true };
	}

	ackAlert(sessionId: string, id: string): StoredCard | null {
		const existing = this.getCard(sessionId, id);
		if (!existing || !existing.alert) return null;
		const now = new Date().toISOString();
		this.#db
			.prepare(
				`UPDATE genui_cards
				 SET alert_acked = 1, revision = ?, updated_at = ?
				 WHERE session_id = ? AND id = ?`,
			)
			.run(existing.revision + 1, now, sessionId, id);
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
