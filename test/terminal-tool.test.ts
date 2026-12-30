// Unit tests for src/web/terminal-tool.ts: verifies attach WebSocket protocol handling
// against Pi Roam's `plugins/terminals/socket-protocol.ts` (`type: "snapshot"` / `type: "ended"`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { captureTerminalSnapshot, stripAnsi, type TerminalSocketLike } from "../src/web/terminal-tool.ts";

class MockTerminalSocket implements TerminalSocketLike {
	binaryType = "";
	onmessage: ((ev: { readonly data: unknown }) => void) | null = null;
	onerror: (() => void) | null = null;
	onclose: (() => void) | null = null;
	closed = false;

	close(): void {
		this.closed = true;
	}

	emitText(payload: unknown): void {
		const data = typeof payload === "string" ? payload : JSON.stringify(payload);
		this.onmessage?.({ data });
	}

	emitBinary(text: string): void {
		const encoded = new TextEncoder().encode(text);
		const buf = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
		this.onmessage?.({ data: buf });
	}
}

describe("terminal-tool", () => {
	it("captures binary snapshot immediately after `{ type: 'snapshot' }` and closes the socket", async () => {
		let sock: MockTerminalSocket | undefined;
		const promise = captureTerminalSnapshot("/terminals/attach/tok123", {
			timeoutMs: 1000,
			createSocket: () => {
				sock = new MockTerminalSocket();
				return sock;
			},
		});

		assert.ok(sock);
		assert.equal(sock.binaryType, "arraybuffer");

		// Ignore keepalive/size/driving frames before snapshot.
		sock.emitText({ type: "ping" });
		sock.emitText({ type: "size", cols: 120, rows: 40 });
		sock.emitText({ type: "driving", drive: null });
		sock.emitText("not-json");

		// Real protocol: `type: "snapshot"` followed by binary screen bytes.
		sock.emitText({ type: "snapshot", cols: 120, rows: 40 });
		sock.emitBinary("\u001b[32mPASS\u001b[0m all tests\r\n");

		const raw = await promise;
		assert.equal(stripAnsi(raw).trim(), "PASS all tests");
		assert.equal(sock.closed, true);
	});

	it("finishes cleanly when `{ type: 'ended' }` arrives even without a snapshot frame", async () => {
		let sock: MockTerminalSocket | undefined;
		const promise = captureTerminalSnapshot("ws://localhost:8080/attach", {
			timeoutMs: 1000,
			createSocket: () => {
				sock = new MockTerminalSocket();
				return sock;
			},
		});

		assert.ok(sock);
		sock.emitBinary("final line\n");
		sock.emitText({ type: "ended", exitCode: 0 });

		const raw = await promise;
		assert.equal(raw, "final line\n");
		assert.equal(sock.closed, true);
	});

	it("resolves with accumulated output on socket error or close", async () => {
		let sock: MockTerminalSocket | undefined;
		const promise = captureTerminalSnapshot("ws://localhost:8080/attach", {
			timeoutMs: 1000,
			createSocket: () => {
				sock = new MockTerminalSocket();
				return sock;
			},
		});

		assert.ok(sock);
		sock.emitBinary("partial");
		sock.onclose?.();

		assert.equal(await promise, "partial");
	});
});
