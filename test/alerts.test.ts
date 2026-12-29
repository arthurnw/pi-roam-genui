// Unit tests for safe alertWhen expression parsing/evaluation, Query() extraction,
// and edge-triggered pinned card alert transitions in GenuiStore.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateAlertExpression, validateAlertExpression } from "../src/openui/alert-expr.ts";
import { extractQueryStatements } from "../src/openui/query-extract.ts";
import { GenuiStore } from "../src/store.ts";

describe("alert-expr", () => {
	it("extracts only real top-level Query() statements and ignores quoted mentions", () => {
		const src = `root = Col([Text("Mentioning Query('git') in prose should not count"), Title(ci.data.status)])
ci = Query("file", {path: "ci-status.json", parse: "json"}, {data: {status: "ok"}}, 10)
g = Query("git", {scope: "uncommitted"}, {files: []}, 15)`;

		const qs = extractQueryStatements(src);
		assert.equal(qs.length, 2);
		assert.deepEqual(qs[0], {
			ident: "ci",
			tool: "file",
			args: { path: "ci-status.json", parse: "json" },
			refreshIntervalSec: 10,
		});
		assert.deepEqual(qs[1], {
			ident: "g",
			tool: "git",
			args: { scope: "uncommitted" },
			refreshIntervalSec: 15,
		});
	});

	it("evaluates comparisons, logical ops, contains, array indexing, and .length safely", () => {
		const scope = {
			ci: {
				text: "ERROR: build failed on linux",
				data: { status: "failed", failed: 2, checks: [{ name: "lint", ok: false }] },
			},
			git: { files: ["a.ts", "b.ts", "c.ts"] },
			state: { $threshold: 2 },
		};

		assert.equal(evaluateAlertExpression('ci.data.status == "failed"', scope), true);
		assert.equal(evaluateAlertExpression('ci.data.status == "passed"', scope), false);
		assert.equal(evaluateAlertExpression("ci.data.failed >= 2 && git.files.length > 1", scope), true);
		assert.equal(evaluateAlertExpression('!ci.data.checks[0].ok || ci.data.status == "passed"', scope), true);
		assert.equal(evaluateAlertExpression('ci.text contains "ERROR"', scope), true);
		assert.equal(evaluateAlertExpression("state.$threshold == 2", scope), true);
	});

	it("rejects forbidden prototype access and malformed syntax", () => {
		assert.ok(validateAlertExpression("ci.__proto__.polluted == true"));
		assert.ok(validateAlertExpression("ci.constructor == Object"));
		assert.ok(validateAlertExpression('ci.status == "unterminated'));
		assert.equal(validateAlertExpression('ci.data.status == "failed"'), null);
	});
});

describe("GenuiStore edge-triggered alerts", () => {
	it("fires on false->true, stays quiet after dismiss, and re-arms after clearing", () => {
		const store = new GenuiStore(":memory:");
		try {
			const card = store.upsertCard({
				sessionId: "s1",
				id: "ci-watch",
				title: "CI Monitor",
				source: 'root = Col([Title("CI")])',
				pinned: true,
				alertWhen: 'ci.data.status == "failed"',
				alertMessage: "CI build failed!",
				alertIntervalSec: 10,
			});
			assert.equal(card.alert?.active, false);
			assert.equal(store.countActiveAlerts("s1"), 0);

			// Transition false -> true fires alert
			const fired = store.reportAlertState("s1", "ci-watch", true);
			assert.ok(fired?.changed);
			assert.equal(fired?.card.alert?.active, true);
			assert.equal(fired?.card.alert?.acked, false);
			assert.ok(fired?.card.alert?.firedAt);
			assert.equal(store.countActiveAlerts("s1"), 1);

			// User dismisses -> active remains true, acked becomes true, active alert count drops to 0
			const acked = store.ackAlert("s1", "ci-watch");
			assert.equal(acked?.alert?.active, true);
			assert.equal(acked?.alert?.acked, true);
			assert.equal(store.countActiveAlerts("s1"), 0);

			// Still true -> no change, does not re-fire
			const stillTrue = store.reportAlertState("s1", "ci-watch", true);
			assert.equal(stillTrue?.changed, false);
			assert.equal(store.countActiveAlerts("s1"), 0);

			// Condition clears (true -> false) -> resets active & acked
			const cleared = store.reportAlertState("s1", "ci-watch", false);
			assert.equal(cleared?.changed, true);
			assert.equal(cleared?.card.alert?.active, false);
			assert.equal(cleared?.card.alert?.acked, false);

			// Next false -> true fires again!
			const refired = store.reportAlertState("s1", "ci-watch", true);
			assert.equal(refired?.changed, true);
			assert.equal(store.countActiveAlerts("s1"), 1);

			// Transient error preserves active alert state and records lastError
			const errored = store.reportAlertState("s1", "ci-watch", false, "File not found");
			assert.equal(errored?.changed, false);
			assert.equal(errored?.card.alert?.active, true);
			assert.equal(errored?.card.alert?.lastError, "File not found");
			assert.equal(store.countActiveAlerts("s1"), 1);

			// Clearing alertWhen removes the alert rule completely
			const clearedRule = store.updateCard({ sessionId: "s1", id: "ci-watch", alertWhen: "" });
			assert.equal(clearedRule?.alert, null);
			assert.equal(store.countActiveAlerts("s1"), 0);
		} finally {
			store.close();
		}
	});
});
