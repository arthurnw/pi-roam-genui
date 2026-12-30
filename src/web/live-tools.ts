// Builds OpenUI's live `toolProvider` ({ git, file, session, terminal }) wired to Pi Roam's native
// permission-checked remotes (Vcs, Files, AgentKind, SessionSpend, Terminals).
// Every host remote is strictly opt-in via LiveToolsOptions so idle workers are never woken unnecessarily.

import {
	EpochMs,
	idOf,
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
import { Files } from "@earendil-works/pi-roam/v1/files";
import { type ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind, SessionSpend } from "@earendil-works/pi-roam/v1/sessions";
import { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { Vcs, type VcsRange } from "@earendil-works/pi-roam/v1/vcs";
import { useAction, useHeld, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useMemo, useRef } from "react";

const NO_MEMBERS = [] as const;
const SPEND_MEMBERS = ["spend"] as const;
const AGENT_MEMBERS = ["conversations", "subagents", "model", "location", "main"] as const;
const TERMINAL_MEMBERS = ["terminals", "screens"] as const;

// Minimal read-only client handle for Pi Roam's server-hosted `pi.terminals.terminals` remote (admitPresent).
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

const TerminalsRemote = piTerminalsRef.remote("terminals", {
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

function captureTerminalSnapshot(attachPath: string, timeoutMs = 2500): Promise<string> {
	if (typeof window === "undefined" || typeof WebSocket === "undefined") {
		return Promise.resolve("");
	}
	return new Promise((resolve) => {
		let done = false;
		let waitingSnapshot = false;
		const chunks: string[] = [];
		const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
		const wsUrl = attachPath.startsWith("ws") ? attachPath : `${proto}//${window.location.host}${attachPath}`;
		const ws = new WebSocket(wsUrl);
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
					const msg = JSON.parse(ev.data) as { kind?: string };
					if (msg.kind === "snapshot") {
						waitingSnapshot = true;
					} else if (msg.kind === "ended" && chunks.length > 0) {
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

function resolvePath(folder: string, inputPath: string): string {
	const trimmed = inputPath.trim();
	if (trimmed.startsWith("/") || trimmed.startsWith("~")) return trimmed;
	const cleanFolder = folder.endsWith("/") ? folder.slice(0, -1) : folder;
	const cleanRel = trimmed.replace(/^\.\//, "");
	return `${cleanFolder}/${cleanRel}`;
}

function gitError(error: string, extra?: { branch?: string; base?: string; root?: string; commits?: unknown[] }) {
	return {
		ok: false,
		branch: extra?.branch ?? "",
		base: extra?.base ?? "",
		root: extra?.root ?? "",
		files: [],
		commits: extra?.commits ?? [],
		error,
	};
}

function fileError(path: string, error: string, size = 0) {
	return { ok: false, path, size, text: "", data: null, error };
}

export type LiveToolsOptions = {
	readonly needVcs?: boolean;
	readonly needFiles?: boolean;
	readonly needSession?: boolean;
	readonly needTerminal?: boolean;
};

export type LiveToolsBundle = {
	readonly toolProvider: Record<string, (args: Record<string, unknown>) => Promise<unknown>>;
	readonly readFileText: (filePath: string) => Promise<string | null>;
	readonly readFileDownloadUrl: (filePath: string) => Promise<string | null>;
	readonly readVcsPatch: (filePath: string) => Promise<string | null>;
	readonly location: Location | null;
};

export function useLiveHostTools(
	session: SessionId,
	conversation: ConversationKey,
	options: LiveToolsOptions = {},
): LiveToolsBundle {
	const needVcs = options.needVcs ?? false;
	const needFiles = options.needFiles ?? false;
	const needSession = options.needSession ?? false;
	const needTerminal = options.needTerminal ?? false;

	const { overlap } = useAction();
	const where = useConversationLocation(session, conversation);
	const location = where.kind === "ready" ? where.chosen : null;

	const vcsHold = useHeld(Vcs, needVcs ? { session } : undefined, NO_MEMBERS);
	const filesHold = useHeld(
		Files,
		needFiles && location ? { workspace: session, machine: location.machine } : undefined,
		NO_MEMBERS,
	);
	// Only hold SessionSpend when a card actually queries `session`, avoiding waking idle session workers.
	const spendHold = useHeld(SessionSpend, needSession ? { session } : undefined, SPEND_MEMBERS);
	// Only hold Terminals when a card actually queries `terminal`.
	const terminalsHold = useHeld(TerminalsRemote, needTerminal ? { session } : undefined, TERMINAL_MEMBERS);

	const agentThings = useThings(session, { kind: AgentKind });
	const ownAgentRow = needSession && agentThings.kind === "ready" ? agentThings.rows.at(-1) : undefined;
	const ownAgentId = needSession && ownAgentRow?.from === null ? idOf(AgentKind, ownAgentRow) : undefined;
	const agentHold = useThing(AgentKind, session, ownAgentId, AGENT_MEMBERS);

	// Keep latest refs so OpenUI's Query() callbacks never go stale without re-creating toolProvider every tick.
	const refs = useRef({
		location,
		vcs: vcsHold.kind === "ready" ? vcsHold.held.plain : undefined,
		files: filesHold.kind === "ready" ? filesHold.held.plain : undefined,
		spend: spendHold.kind === "ready" ? spendHold.held.data.spend : null,
		agent: agentHold.kind === "ready" ? agentHold.held.data : undefined,
		terminalsPlain: terminalsHold.kind === "ready" ? terminalsHold.held.plain : undefined,
		terminalsData: terminalsHold.kind === "ready" ? terminalsHold.held.data : undefined,
	});
	refs.current = {
		location,
		vcs: vcsHold.kind === "ready" ? vcsHold.held.plain : undefined,
		files: filesHold.kind === "ready" ? filesHold.held.plain : undefined,
		spend: spendHold.kind === "ready" ? spendHold.held.data.spend : null,
		agent: agentHold.kind === "ready" ? agentHold.held.data : undefined,
		terminalsPlain: terminalsHold.kind === "ready" ? terminalsHold.held.plain : undefined,
		terminalsData: terminalsHold.kind === "ready" ? terminalsHold.held.data : undefined,
	};

	const readFileText = useCallback(
		async (filePath: string): Promise<string | null> => {
			const { files, location: loc } = refs.current;
			if (!files || !loc) return null;
			const fullPath = resolvePath(loc.folder, filePath);
			const res = await overlap((ctx) => files.read({ path: fullPath }, ctx));
			if (res.kind !== "done") return null;
			return res.value.kind === "text" ? res.value.text : null;
		},
		[overlap],
	);

	const readFileDownloadUrl = useCallback(
		async (filePath: string): Promise<string | null> => {
			const { files, location: loc } = refs.current;
			if (!files || !loc) return null;
			const fullPath = resolvePath(loc.folder, filePath);
			const res = await overlap((ctx) => files.download({ path: fullPath, lasts: "hour" }, ctx));
			if (res.kind !== "done") return null;
			return res.value.url;
		},
		[overlap],
	);

	const readVcsPatch = useCallback(
		async (filePath: string): Promise<string | null> => {
			const { vcs, location: loc } = refs.current;
			if (!vcs || !loc) return null;
			const fullPath = resolvePath(loc.folder, filePath);
			// Try locating the git repository at the file's parent folder first, then session folder.
			const parentDir = fullPath.includes("/") ? fullPath.slice(0, fullPath.lastIndexOf("/")) || "/" : loc.folder;
			const probeLoc = { machine: loc.machine, folder: parentDir };

			let stackAt: { readonly machine: Location["machine"]; readonly folder: string } = probeLoc;
			let stackCall = await overlap((ctx) => vcs.stack({ at: stackAt }, ctx));
			if (stackCall.kind !== "done" || stackCall.value.kind === "none") {
				stackAt = loc;
				stackCall = await overlap((ctx) => vcs.stack({ at: stackAt }, ctx));
			}
			if (stackCall.kind !== "done" || stackCall.value.kind === "none") return null;

			const { stack } = stackCall.value;
			if (stack.revisions.length === 0) return null;

			const rootPrefix = stack.root.endsWith("/") ? stack.root : `${stack.root}/`;
			const repoPath = fullPath.startsWith(rootPrefix)
				? fullPath.slice(rootPrefix.length)
				: filePath.replace(/^\.\//, "");

			const ranges: VcsRange[] = [];
			const working = stack.revisions.find((r) => r.kind === "working");
			if (working) ranges.push({ from: working.revision, to: working.revision });
			const newest = stack.revisions[0]!;
			const oldest = stack.revisions[stack.revisions.length - 1]!;
			if (!working || oldest.revision !== working.revision) {
				ranges.push({ from: oldest.revision, to: newest.revision });
			}

			for (const range of ranges) {
				const patchCall = await overlap((ctx) => vcs.patch({ at: stackAt, range, path: repoPath }, ctx));
				if (patchCall.kind === "done" && patchCall.value.text.trim().length > 0) {
					return patchCall.value.text;
				}
			}
			return null;
		},
		[overlap],
	);

	const toolProvider = useMemo<Record<string, (args: Record<string, unknown>) => Promise<unknown>>>(
		() => ({
			git: async (args) => {
				const { vcs, location: loc } = refs.current;
				if (!vcs || !loc) {
					return gitError("Session has no active folder or VCS access.");
				}
				const stackCall = await overlap((ctx) => vcs.stack({ at: loc }, ctx));
				if (stackCall.kind !== "done") {
					return gitError(stackCall.kind === "failed" ? stackCall.error : "VCS read aborted.");
				}
				const stackRes = stackCall.value;
				if (stackRes.kind === "none") {
					return gitError("Folder is not a git repository.");
				}
				const { stack } = stackRes;
				const scope = args.scope === "branch" ? "branch" : "uncommitted";
				const working = stack.revisions.find((r) => r.kind === "working");
				const commits = stack.revisions
					.filter((r) => r.kind === "commit")
					.slice(0, 30)
					.map((r) => ({ id: r.short, summary: r.title, author: r.author }));

				let range: VcsRange | undefined;
				if (scope === "uncommitted") {
					if (working) {
						range = { from: working.revision, to: working.revision };
					}
				} else if (stack.revisions.length > 0) {
					const newest = stack.revisions[0]!;
					const oldest = stack.revisions[stack.revisions.length - 1]!;
					range = { from: oldest.revision, to: newest.revision };
				}

				if (!range) {
					return {
						ok: true,
						branch: stack.branch,
						base: stack.base?.name ?? "",
						root: stack.root,
						files: [],
						commits,
					};
				}

				const filesCall = await overlap((ctx) => vcs.files({ at: loc, range }, ctx));
				if (filesCall.kind !== "done") {
					return gitError(filesCall.kind === "failed" ? filesCall.error : "Failed to list changed files.", {
						branch: stack.branch,
						base: stack.base?.name ?? "",
						root: stack.root,
						commits,
					});
				}
				const changed = filesCall.value;
				return {
					ok: true,
					branch: stack.branch,
					base: stack.base?.name ?? "",
					root: stack.root,
					files: changed.files.map((f) => ({
						path: f.path,
						status: f.status,
						added: f.additions,
						removed: f.deletions,
						...(f.previous ? { previous: f.previous } : {}),
					})),
					commits,
				};
			},

			file: async (args) => {
				const { files, location: loc } = refs.current;
				const rawPath = typeof args.path === "string" ? args.path.trim() : "";
				if (!rawPath) {
					return fileError("", "Missing `path` argument.");
				}
				if (!files || !loc) {
					return fileError(rawPath, "Files access unavailable.");
				}
				const fullPath = resolvePath(loc.folder, rawPath);
				const readCall = await overlap((ctx) => files.read({ path: fullPath }, ctx));
				if (readCall.kind !== "done") {
					return fileError(rawPath, readCall.kind === "failed" ? readCall.error : "Read cancelled.");
				}
				const content = readCall.value;
				if (content.kind !== "text") {
					return fileError(rawPath, "File is binary or exceeds text size limit.", content.size);
				}
				const wantsJson =
					args.parse === "json" || (args.parse !== "text" && rawPath.toLowerCase().endsWith(".json"));
				let data: unknown = null;
				if (wantsJson) {
					try {
						data = JSON.parse(content.text);
					} catch {
						data = null;
					}
				}
				return { ok: true, path: rawPath, size: content.size, text: content.text, data };
			},

			session: async () => {
				const { agent, spend, location: loc } = refs.current;
				const mainKey = agent?.main ?? null;
				const convs = agent?.conversations.rows ?? [];
				const mainConv = convs.find((c) => c.conversation === mainKey) ?? convs[0];
				const subagents = (agent?.subagents.rows ?? []).map((s) => ({
					name: s.name,
					status: s.run.kind,
					model: s.model ? `${s.model.provider}/${s.model.model}` : "",
				}));

				let totalCost = 0;
				let totalTokens = 0;
				if (spend) {
					for (const c of spend.conversations) {
						const costs = c.costs as unknown as Record<string, unknown>;
						if (typeof costs.total === "number") totalCost += costs.total;
						const tokens = costs.tokens as Record<string, unknown> | undefined;
						if (tokens && typeof tokens.total === "number") totalTokens += tokens.total;
					}
				}

				const modelObj = mainConv?.model ?? agent?.model ?? null;
				return {
					ok: true,
					model: modelObj ? `${modelObj.provider}/${modelObj.model}` : "",
					location: loc?.folder ?? agent?.location?.folder ?? "",
					mainStatus: mainConv?.run.kind ?? "idle",
					subagents,
					totalCost: Math.round(totalCost * 10000) / 10000,
					totalTokens,
				};
			},

			terminal: async (args) => {
				const { terminalsPlain, terminalsData } = refs.current;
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
					typeof args.tailLines === "number" && args.tailLines > 0
						? Math.min(200, Math.floor(args.tailLines))
						: 40;

				if (target && includeOutput) {
					const attachCall = await overlap((ctx) => terminalsPlain.attach({ terminal: target.terminal }, ctx));
					if (attachCall.kind === "done" && attachCall.value.url) {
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
			},
		}),
		[overlap],
	);

	return { toolProvider, readFileText, readFileDownloadUrl, readVcsPatch, location };
}
