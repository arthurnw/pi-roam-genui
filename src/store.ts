// SQLite-backed persistence for anw.genui cards, server-synced user state, pinned cards, and pinned card alerts.
// Uses Node 26's built-in `node:sqlite` (zero native addons, hot-reload safe).

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type CardAlert = {
	readonly when: string;
	readonly message: string;
	readonly intervalSec: number;
	readonly active: boolean;
	readonly acked: boolean;
	readonly firedAt: string | null;
	readonly lastError: string | null;
};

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
	readonly alert: CardAlert | null;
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
	if (typeof sec !== "number" || !Number.isFinite(sec)) return 15;
	return Math.max(5, Math.min(300, Math.round(sec)));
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
		const now = new Date().toISOString();
		const id = input.id?.trim() || this.nextCardId(input.sessionId);
		const existing = this.getCard(input.sessionId, id);

		if (existing) {
			const nextState = input.state ? { ...existing.state, ...input.state } : existing.state;
			const nextPinned = input.pinned ?? existing.pinned;
			const nextInline = input.inlineShown ?? existing.inlineShown;
			const nextTitle = input.title ?? existing.title;
			const nextAlertWhen = input.alertWhen !== undefined ? input.alertWhen.trim() : (existing.alert?.when ?? "");
			const nextAlertMsg =
				input.alertMessage !== undefined ? input.alertMessage.trim() : (existing.alert?.message ?? "");
			const nextAlertInt =
				input.alertIntervalSec !== undefined
					? clampInterval(input.alertIntervalSec)
					: (existing.alert?.intervalSec ?? 15);
			const alertChanged = input.alertWhen !== undefined && nextAlertWhen !== (existing.alert?.when ?? "");

			this.#db
				.prepare(
					`UPDATE genui_cards
					 SET title = ?, source = ?, state_json = ?, user_dirty = 0,
					     pinned = ?, inline_shown = ?,
					     alert_when = ?, alert_message = ?, alert_interval_sec = ?,
					     alert_active = ?, alert_acked = ?, alert_fired_at = ?,
					     revision = ?, updated_at = ?
					 WHERE session_id = ? AND id = ?`,
				)
				.run(
					nextTitle,
					input.source,
					JSON.stringify(nextState),
					nextPinned ? 1 : 0,
					nextInline ? 1 : 0,
					nextAlertWhen,
					nextAlertMsg,
					nextAlertInt,
					alertChanged || !nextAlertWhen ? 0 : existing.alert?.active ? 1 : 0,
					alertChanged || !nextAlertWhen ? 0 : existing.alert?.acked ? 1 : 0,
					alertChanged || !nextAlertWhen ? null : (existing.alert?.firedAt ?? null),
					existing.revision + 1,
					now,
					input.sessionId,
					id,
				);
			return this.getCard(input.sessionId, id)!;
		}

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
		const now = new Date().toISOString();
		const nextState =
			input.state === undefined
				? existing.state
				: input.replaceState
					? input.state
					: { ...existing.state, ...input.state };
		const nextPinned = input.pinned ?? existing.pinned;
		const nextPinOrder = nextPinned && !existing.pinned ? this.countPinned(input.sessionId) : existing.pinOrder;
		const nextAlertWhen = input.alertWhen !== undefined ? input.alertWhen.trim() : (existing.alert?.when ?? "");
		const nextAlertMsg =
			input.alertMessage !== undefined ? input.alertMessage.trim() : (existing.alert?.message ?? "");
		const nextAlertInt =
			input.alertIntervalSec !== undefined
				? clampInterval(input.alertIntervalSec)
				: (existing.alert?.intervalSec ?? 15);
		const alertChanged = input.alertWhen !== undefined && nextAlertWhen !== (existing.alert?.when ?? "");

		this.#db
			.prepare(
				`UPDATE genui_cards
				 SET title = ?, source = ?, state_json = ?, user_dirty = 0,
				     pinned = ?, pin_order = ?,
				     alert_when = ?, alert_message = ?, alert_interval_sec = ?,
				     alert_active = ?, alert_acked = ?, alert_fired_at = ?,
				     revision = ?, updated_at = ?
				 WHERE session_id = ? AND id = ?`,
			)
			.run(
				input.title ?? existing.title,
				input.source ?? existing.source,
				JSON.stringify(nextState),
				nextPinned ? 1 : 0,
				nextPinOrder,
				nextAlertWhen,
				nextAlertMsg,
				nextAlertInt,
				alertChanged || !nextAlertWhen ? 0 : existing.alert?.active ? 1 : 0,
				alertChanged || !nextAlertWhen ? 0 : existing.alert?.acked ? 1 : 0,
				alertChanged || !nextAlertWhen ? null : (existing.alert?.firedAt ?? null),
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
