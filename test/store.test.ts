// Unit tests for GenuiStore (node:sqlite persistence, state sync, pinning, session cleanup).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GenuiStore } from "../src/store.ts";

describe("GenuiStore", () => {
	it("creates, updates, persists user state, pins, and cleans up session cards", () => {
		const store = new GenuiStore(":memory:");
		try {
			const c1 = store.upsertCard({
				sessionId: "sess-1",
				title: "Status",
				source: 'root = Col([Title("Hi")])',
			});
			assert.equal(c1.id, "card-1");
			assert.equal(c1.revision, 1);
			assert.equal(c1.pinned, false);
			assert.equal(store.countPinned("sess-1"), 0);

			// Pin card
			const pinned = store.setPinned("sess-1", "card-1", true);
			assert.ok(pinned);
			assert.equal(pinned.pinned, true);
			assert.equal(store.countPinned("sess-1"), 1);

			// User adjusts state
			const edited = store.setUserState("sess-1", "card-1", { $seats: 20 });
			assert.ok(edited);
			assert.equal(edited.userDirty, true);
			assert.deepEqual(edited.state, { $seats: 20 });
			assert.match(store.formatPendingNotice("sess-1"), /card-1.*\$seats/);

			// Agent reads and clears dirty flag
			store.markAgentRead("sess-1", "card-1");
			assert.equal(store.formatPendingNotice("sess-1"), "");

			// Agent updates card in place while preserving state
			const updated = store.updateCard({
				sessionId: "sess-1",
				id: "card-1",
				source: 'root = Col([Title("Updated")])',
				state: { $plan: "Pro" },
			});
			assert.ok(updated);
			assert.equal(updated.revision, 4);
			assert.deepEqual(updated.state, { $seats: 20, $plan: "Pro" });

			// Cleanup on session delete
			store.deleteSession("sess-1");
			assert.equal(store.listCards("sess-1").length, 0);
			assert.equal(store.countPinned("sess-1"), 0);
		} finally {
			store.close();
		}
	});

	it("reorders pinned cards cleanly while preserving any omitted pinned cards at the end", () => {
		const store = new GenuiStore(":memory:");
		try {
			store.upsertCard({ sessionId: "s", id: "a", source: 'root = Col([Title("A")])', pinned: true });
			store.upsertCard({ sessionId: "s", id: "b", source: 'root = Col([Title("B")])', pinned: true });
			store.upsertCard({ sessionId: "s", id: "c", source: 'root = Col([Title("C")])', pinned: true });
			store.upsertCard({ sessionId: "s", id: "d", source: 'root = Col([Title("D")])', pinned: false });

			const reordered = store.reorderPinned("s", ["c", "a"]);
			assert.deepEqual(
				reordered.map((x) => x.id),
				["c", "a", "b"],
			);
			assert.deepEqual(
				store.listCards("s", { pinnedOnly: true }).map((x) => x.id),
				["c", "a", "b"],
			);
		} finally {
			store.close();
		}
	});
});
