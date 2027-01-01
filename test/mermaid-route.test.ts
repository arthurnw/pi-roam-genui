import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MERMAID_SCRIPT_PATH } from "../routes.ts";
import { mermaidHttpContribution } from "../server.ts";

describe("mermaidHttpContribution", () => {
	it("registers the Mermaid script in CSP scripts and serves it as a public route", async () => {
		const sample = new TextEncoder().encode("window.mermaid = {};");
		const http = mermaidHttpContribution(async () => sample);

		assert.deepEqual(http.scripts, [MERMAID_SCRIPT_PATH]);

		const routeKey = `GET ${MERMAID_SCRIPT_PATH}`;
		const route = http.routes[routeKey];
		assert.ok(route, `expected route ${routeKey}`);
		assert.equal(route.public, true);

		const response = await route.handler();
		assert.equal(response.kind, "bytes");
		assert.equal(response.mime, "application/javascript; charset=utf-8");
		assert.equal(response.size, sample.byteLength);
		assert.deepEqual(await response.read(0, sample.byteLength), sample);
	});
});
