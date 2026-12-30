import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatAlertMessage } from "../src/openui/alert-expr.ts";
import { formatFormReply, safeWebUrl, statesEqual } from "../src/web/card-helpers.ts";

describe("card-helpers", () => {
	it("formats form replies while skipping internal __ keys and empty values", () => {
		assert.equal(formatFormReply("Submitted"), "Submitted");
		assert.equal(
			formatFormReply("Deploy", {
				__submitted: { summary: "old" },
				$env: { value: "prod" },
				$dryRun: false,
				$empty: "",
			}),
			"Deploy\n\nenv: prod\ndryRun: false",
		);
	});

	it("allows only http and https URLs", () => {
		assert.equal(safeWebUrl("https://example.com/a"), "https://example.com/a");
		assert.equal(safeWebUrl("http://localhost:3000"), "http://localhost:3000/");
		assert.equal(safeWebUrl("javascript:alert(1)"), undefined);
		assert.equal(safeWebUrl("not-a-url"), undefined);
		assert.equal(safeWebUrl(42), undefined);
	});

	it("compares persisted card state objects regardless of key order", () => {
		assert.equal(statesEqual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
		assert.equal(statesEqual({ a: 1 }, { a: 2 }), false);
		assert.equal(statesEqual({ a: 1 }, { a: 1, b: 2 }), false);
	});

	it("formats alert messages with condition fallback", () => {
		assert.equal(formatAlertMessage({ message: "Build failed", when: "ci.failed > 0" }), "Build failed");
		assert.equal(formatAlertMessage({ message: "", when: "ci.failed > 0" }), "Condition met: ci.failed > 0");
	});
});
