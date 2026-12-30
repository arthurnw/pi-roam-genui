// Isolated browser client for Pi Roam's `pi.terminals` remote and attach WebSocket protocol.
// Pi Roam's `@earendil-works/pi-roam/v1/terminals` public contract only exports `TerminalId` and tool switches;
// browser screen snapshots go through `pi.terminals/terminals` (`attach` -> one-shot WebSocket matching
// `plugins/terminals/socket-protocol.ts`).

import {
	EpochMs,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	plugin,
	Server,
	SessionId,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "@earendil-works/pi-roam/v1/terminals";

export const TERMINAL_MEMBERS = ["terminals", "screens"] as const;

const piTerminalsRef = plugin("pi.terminals");

const TerminalRunSchema = union([
	obj({ kind: lit("running") }),
	obj({ kind: lit("ended"), at: EpochMs, exitCode: union([int(), nul()]) }),
]);

const TerminalRowSchema = obj({
	terminal: TerminalId,
	number: int({ min: 1 }),
	name: str(),
	location: Location,
	opener: unknown(),
	openedAt: EpochMs,
	run: TerminalRunSchema,
});

const TerminalScreenSchema = obj({
	terminal: TerminalId,
	title: str(),
	reachable: unknown(),
	outputAt: int(),
});

export const TerminalsRemote = piTerminalsRef.remote("terminals", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		terminals: listOf(TerminalRowSchema),
		screens: listOf(TerminalScreenSchema),
	},
	methods: {
		attach: method(obj({ terminal: TerminalId }), obj({ url: str() })),
	},
});

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const ANSI_ESCAPE_RE = new RegExp(
	`${ESC}(?:\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|\\[[0-?]*[ -/]*[@-~]|[@-Z\\\\-_])`,
	"g",
);

/** Strip ANSI/OSC terminal escape sequences for clean plain-text terminal output display. */
export function stripAnsi(raw: string): string {
	return raw.replace(ANSI_ESCAPE_RE, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export type TerminalSocketLike = {
	binaryType: string;
	onmessage: ((ev: { readonly data: unknown }) => void) | null;
	onerror: (() => void) | null;
	onclose: (() => void) | null;
	close: () => void;
};

export type CaptureSnapshotOptions = {
	readonly timeoutMs?: number;
	readonly createSocket?: (url: string) => TerminalSocketLike;
};

function resolveWsUrl(attachPath: string): string {
	if (attachPath.startsWith("ws://") || attachPath.startsWith("wss://")) return attachPath;
	if (typeof window === "undefined") return attachPath;
	const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
	return `${proto}//${window.location.host}${attachPath}`;
}

/**
 * Connect to a `pi.terminals` attach WebSocket and capture its initial screen snapshot.
 * Follows `plugins/terminals/socket-protocol.ts`:
 * - Text frame `{ type: "snapshot", cols, rows }` precedes a binary `ArrayBuffer` frame containing the screen bytes.
 * - Text frame `{ type: "ended", exitCode }` indicates the program exited and the socket will close.
 */
export function captureTerminalSnapshot(attachPath: string, options: CaptureSnapshotOptions = {}): Promise<string> {
	const { timeoutMs = 2500, createSocket } = options;
	if (!createSocket && (typeof window === "undefined" || typeof WebSocket === "undefined")) {
		return Promise.resolve("");
	}

	return new Promise((resolve) => {
		let done = false;
		let waitingSnapshot = false;
		const chunks: string[] = [];
		const wsUrl = resolveWsUrl(attachPath);
		const ws: TerminalSocketLike = createSocket
			? createSocket(wsUrl)
			: (new WebSocket(wsUrl) as unknown as TerminalSocketLike);
		ws.binaryType = "arraybuffer";

		const finish = (text: string) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			try {
				ws.close();
			} catch {
				// Ignore close errors.
			}
			resolve(text);
		};

		const timer = setTimeout(() => finish(chunks.join("")), timeoutMs);

		ws.onmessage = (ev) => {
			if (typeof ev.data === "string") {
				try {
					const msg = JSON.parse(ev.data) as { type?: string };
					if (msg.type === "snapshot") {
						waitingSnapshot = true;
					} else if (msg.type === "ended") {
						finish(chunks.join(""));
					}
				} catch {
					// Ignore malformed control frame.
				}
				return;
			}
			if (ev.data instanceof ArrayBuffer) {
				const decoded = new TextDecoder("utf-8", { fatal: false }).decode(ev.data);
				chunks.push(decoded);
				if (waitingSnapshot) {
					finish(chunks.join(""));
				}
			}
		};

		ws.onerror = () => finish(chunks.join(""));
		ws.onclose = () => finish(chunks.join(""));
	});
}

type TerminalRowLike = {
	readonly terminal: TerminalId;
	readonly number: number;
	readonly name: string;
	readonly location: { readonly folder: string };
	readonly run: { readonly kind: "running" } | { readonly kind: "ended"; readonly exitCode: number | null };
};

type TerminalScreenLike = {
	readonly terminal: TerminalId;
	readonly title: string;
	readonly reachable: unknown;
};

export type TerminalQueryDeps = {
	readonly terminalsPlain:
		| { readonly attach: (args: { terminal: TerminalId }, ctx: never) => Promise<{ readonly url: string }> }
		| undefined;
	readonly terminalsData:
		| {
				readonly terminals: { readonly rows: readonly TerminalRowLike[] };
				readonly screens: { readonly rows: readonly TerminalScreenLike[] };
		  }
		| undefined;
	readonly attachTerminal: (
		terminal: TerminalId,
	) => Promise<{ readonly kind: "done"; readonly value: { readonly url: string } } | { readonly kind: string }>;
};

export async function executeTerminalQuery(args: Record<string, unknown>, deps: TerminalQueryDeps): Promise<unknown> {
	const { terminalsPlain, terminalsData, attachTerminal } = deps;
	if (!terminalsPlain || !terminalsData) {
		return { ok: false, windows: [], activeWindow: null, output: "", error: "Terminals unavailable." };
	}
	const screenMap = new Map(terminalsData.screens.rows.map((s) => [s.terminal, s]));
	const windows = terminalsData.terminals.rows.map((row) => {
		const screen = screenMap.get(row.terminal);
		return {
			window: row.number,
			terminal: row.terminal,
			name: row.name,
			title: screen?.title ?? "",
			status: row.run.kind,
			exitCode: row.run.kind === "ended" ? row.run.exitCode : null,
			reachable: Boolean(screen?.reachable ?? row.run.kind === "running"),
			folder: row.location.folder,
		};
	});

	const reqWin = args.window;
	const target =
		typeof reqWin === "number"
			? windows.find((w) => w.window === reqWin)
			: typeof reqWin === "string" && reqWin.trim().length > 0
				? windows.find((w) => w.name === reqWin.trim() || w.terminal === reqWin.trim())
				: (windows.find((w) => w.status === "running") ?? windows[windows.length - 1]);

	let output = "";
	const includeOutput = args.includeOutput !== false;
	const tailLines =
		typeof args.tailLines === "number" && args.tailLines > 0 ? Math.min(200, Math.floor(args.tailLines)) : 40;

	if (target && includeOutput) {
		const attachCall = await attachTerminal(target.terminal);
		if (attachCall.kind === "done" && "value" in attachCall && attachCall.value.url) {
			const raw = await captureTerminalSnapshot(attachCall.value.url);
			const clean = stripAnsi(raw).trimEnd();
			const lines = clean ? clean.split("\n") : [];
			output = lines.slice(-tailLines).join("\n");
		}
	}

	return {
		ok: true,
		windows,
		activeWindow: target ?? null,
		output,
	};
}
