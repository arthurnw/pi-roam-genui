// Worker facet for anw.genui: exposes `anw__genui__tools__*` (guide, draw, update, pin, unpin, list, read),
// validates OpenUI Lang against our extended catalog before emitting inline transcript entries,
// and injects a compact GenUI prompt summary + pending user-edit notices.

import {
	agentTool,
	arr,
	bool,
	contribute,
	defineFacet,
	int,
	type JsonValue,
	obj,
	opt,
	type SessionId,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	answered,
	defineTool,
	managedPart,
	SessionSettings,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	CardState,
	GENUI_SWITCHES,
	type GenuiSwitch,
	GenuiToolsKind,
	MAX_ALERT_EXPR_CHARS,
	MAX_ALERT_INTERVAL_SEC,
	MAX_CARD_CHARS,
	MIN_ALERT_INTERVAL_SEC,
	SessionGenui,
} from "./contract.ts";
import { GenuiCardEntry, genuiPlugin } from "./plugin.ts";
import { validateAlertExpression } from "./src/openui/alert-expr.ts";
import { DEV_COMPONENT_SPECS, LIVE_QUERY_TOOLS } from "./src/openui/dev-specs.ts";
import { buildGuide, isMainConversation, PROMPT_SUMMARY } from "./src/openui/guide.ts";
import { patchCardSource, validateCardSource } from "./src/openui/validate.ts";

const COMPONENT_NAMES_LIST = DEV_COMPONENT_SPECS.map((s) => s.name).join(", ");
const QUERY_TOOLS_PIPE = LIVE_QUERY_TOOLS.map((t) => `'${t}'`).join("|");
const QUERY_TOOLS_SLASH = LIVE_QUERY_TOOLS.join("/");

const ALERT_PARAMS = {
	alertWhen: opt(str({ max: MAX_ALERT_EXPR_CHARS })),
	alertMessage: opt(str({ max: 300 })),
	alertIntervalSec: opt(int({ min: MIN_ALERT_INTERVAL_SEC, max: MAX_ALERT_INTERVAL_SEC })),
};

function checkAlertWhen(alertWhen: string | undefined) {
	if (!alertWhen) return null;
	const err = validateAlertExpression(alertWhen);
	return err ? answered({ ok: false, errors: [`Invalid alertWhen: ${err}`] } as JsonValue) : null;
}

function cardWriteResponse(
	base: Record<string, unknown>,
	validation?: { readonly queries: readonly string[]; readonly warnings: readonly string[] },
) {
	return answered({
		ok: true,
		...base,
		...(validation ? { queries: [...validation.queries] } : {}),
		...(validation && validation.warnings.length > 0 ? { warnings: [...validation.warnings] } : {}),
	} as JsonValue);
}

type ChordCtx = Parameters<Parameters<typeof chord>[0]>[0];
type ChordExecContext = Parameters<typeof chord>[1];

function genuiTools(session: SessionId) {
	const getRemote = (ctx: ChordCtx) => ctx.get(SessionGenui, { session });
	const withGenui = async <T>(
		fn: (remote: Awaited<ReturnType<typeof getRemote>>, ctx: ChordCtx) => Promise<T>,
		context: ChordExecContext,
	): Promise<T> => await chord(async (ctx) => fn(await getRemote(ctx), ctx), context);
	const guidedConversations = new Set<string>();

	return {
		guide: defineTool({
			name: agentTool(GenuiToolsKind.name, "guide"),
			description: `Read OpenUI Lang syntax, dev-native & dashboard component signatures (${COMPONENT_NAMES_LIST}), expression helpers (lists, stats, dates, text), and live Query(${QUERY_TOOLS_PIPE}) docs. Pass \`parts\` to fetch specific parts; omit for the index and basics.`,
			parameters: obj({
				parts: opt(arr(str({ min: 1, max: 64 }))),
			}),
			structuredOutputSchema: str(),
			execute: async ({ parts }, api) => {
				const conv = String(api.conversationId);
				const alreadyGuided = guidedConversations.has(conv);
				guidedConversations.add(conv);
				return answered(buildGuide(parts, { includeBasics: !alreadyGuided }));
			},
		}),

		draw: defineTool({
			name: agentTool(GenuiToolsKind.name, "draw"),
			description:
				"Validate and render an interactive OpenUI Lang card inline in the transcript. Optionally set `pin: true` to also pin it in the session's Pinned Cards pane, or provide a stable `id` for later `update` calls.",
			parameters: obj({
				card: str({ min: 1, max: MAX_CARD_CHARS }),
				title: opt(str({ max: 200 })),
				id: opt(str({ min: 1, max: 80 })),
				pin: opt(bool()),
				state: opt(CardState),
				...ALERT_PARAMS,
			}),
			structuredOutputSchema: unknown(),
			execute: async ({ card, title, id, pin, state, alertWhen, alertMessage, alertIntervalSec }, api, context) => {
				const check = validateCardSource(card);
				if (!check.ok) {
					return answered({
						ok: false,
						errors: [...check.errors],
						hint: "Fix the OpenUI Lang errors above (call anw__genui__tools__guide if needed) and retry draw.",
					} as JsonValue);
				}
				const alertErr = checkAlertWhen(alertWhen);
				if (alertErr) return alertErr;

				const stored = await withGenui(
					(remote, ctx) =>
						remote.upsert(
							{
								id,
								conversation: String(api.conversationId),
								title: title ?? "",
								source: card,
								state,
								pinned: pin === true,
								inlineShown: true,
								alertWhen,
								alertMessage,
								alertIntervalSec,
							},
							ctx,
						),
					context,
				);

				await api.commit(async (tx) => {
					await tx.appendEntry(GenuiCardEntry, api.conversationId, {
						data: {
							cardId: stored.id,
							title: stored.title,
							source: stored.source,
						},
					});
				}, context);

				return cardWriteResponse(
					{
						cardId: stored.id,
						revision: stored.revision,
						pinned: stored.pinned,
						note: "Shown inline in the transcript. Don't repeat its contents in prose.",
					},
					check,
				);
			},
		}),

		update: defineTool({
			name: agentTool(GenuiToolsKind.name, "update"),
			description:
				"Update an existing GenUI card in place by `id` (updates both inline and pinned views live). Supply full `card` source, a partial OpenUI Lang `patch` (merged by statement name), new `state` values, `title`, or `pin`.",
			parameters: obj({
				id: str({ min: 1, max: 80 }),
				card: opt(str({ min: 1, max: MAX_CARD_CHARS })),
				patch: opt(str({ min: 1, max: MAX_CARD_CHARS })),
				title: opt(str({ max: 200 })),
				state: opt(CardState),
				replaceState: opt(bool()),
				pin: opt(bool()),
				...ALERT_PARAMS,
			}),
			structuredOutputSchema: unknown(),
			execute: async (
				{ id, card, patch, title, state, replaceState, pin, alertWhen, alertMessage, alertIntervalSec },
				_api,
				context,
			) => {
				const existing = await withGenui((remote, ctx) => remote.get({ id }, ctx), context);
				if (!existing) {
					return answered({ ok: false, error: `Card "${id}" not found in this session.` } as JsonValue);
				}

				const nextSource =
					card !== undefined ? card : patch !== undefined ? patchCardSource(existing.source, patch) : undefined;
				let validation: { readonly queries: readonly string[]; readonly warnings: readonly string[] } | undefined;
				if (nextSource !== undefined) {
					const check = validateCardSource(nextSource);
					if (!check.ok) {
						return answered({ ok: false, errors: [...check.errors] } as JsonValue);
					}
					validation = check;
				}
				const alertErr = checkAlertWhen(alertWhen);
				if (alertErr) return alertErr;

				const updated = await withGenui(
					(remote, ctx) =>
						remote.update(
							{
								id,
								title,
								source: nextSource,
								state,
								replaceState,
								pinned: pin,
								alertWhen,
								alertMessage,
								alertIntervalSec,
							},
							ctx,
						),
					context,
				);

				return cardWriteResponse(
					{
						cardId: updated.id,
						revision: updated.revision,
						pinned: updated.pinned,
						alert: updated.alert,
					},
					validation,
				);
			},
		}),

		pin: defineTool({
			name: agentTool(GenuiToolsKind.name, "pin"),
			description:
				'Pin an existing card by `id` to the session\'s Pinned Cards pane, OR pass `card` (OpenUI Lang) to create and pin a live pane card directly without emitting a transcript card. Optionally set `alertWhen` (e.g. `ci.data.status == "failed"`), `alertMessage`, and `alertIntervalSec` to raise a badge + toast when a live condition turns true.',
			parameters: obj({
				id: opt(str({ min: 1, max: 80 })),
				card: opt(str({ min: 1, max: MAX_CARD_CHARS })),
				title: opt(str({ max: 200 })),
				state: opt(CardState),
				...ALERT_PARAMS,
			}),
			structuredOutputSchema: unknown(),
			execute: async ({ id, card, title, state, alertWhen, alertMessage, alertIntervalSec }, api, context) => {
				const alertErr = checkAlertWhen(alertWhen);
				if (alertErr) return alertErr;

				if (card !== undefined) {
					const check = validateCardSource(card);
					if (!check.ok) {
						return answered({ ok: false, errors: [...check.errors] } as JsonValue);
					}
					const stored = await withGenui(
						(remote, ctx) =>
							remote.upsert(
								{
									id,
									conversation: String(api.conversationId),
									title: title ?? "",
									source: card,
									state,
									pinned: true,
									inlineShown: false,
									alertWhen,
									alertMessage,
									alertIntervalSec,
								},
								ctx,
							),
						context,
					);
					return cardWriteResponse(
						{
							cardId: stored.id,
							revision: stored.revision,
							pinned: true,
							alert: stored.alert,
						},
						check,
					);
				}

				if (!id) {
					return answered({
						ok: false,
						error: "Provide either an existing `id` or new `card` source to pin.",
					} as JsonValue);
				}
				const pinned = await withGenui(
					(remote, ctx) =>
						alertWhen !== undefined || alertMessage !== undefined || alertIntervalSec !== undefined
							? remote.update({ id, pinned: true, alertWhen, alertMessage, alertIntervalSec }, ctx)
							: remote.setPinned({ id, pinned: true, by: "agent" }, ctx),
					context,
				);
				return answered({
					ok: true,
					cardId: pinned.id,
					revision: pinned.revision,
					pinned: true,
					alert: pinned.alert,
				} as JsonValue);
			},
		}),

		unpin: defineTool({
			name: agentTool(GenuiToolsKind.name, "unpin"),
			description: "Remove a card from the session's Pinned Cards pane by `id`.",
			parameters: obj({
				id: str({ min: 1, max: 80 }),
			}),
			structuredOutputSchema: unknown(),
			execute: async ({ id }, _api, context) => {
				const updated = await withGenui(
					(remote, ctx) => remote.setPinned({ id, pinned: false, by: "agent" }, ctx),
					context,
				);
				return answered({ ok: true, cardId: updated.id, pinned: false } as JsonValue);
			},
		}),

		list: defineTool({
			name: agentTool(GenuiToolsKind.name, "list"),
			description:
				"List GenUI cards in this session (inline and pinned) with their ids, titles, revisions, and user-edited state keys.",
			parameters: obj({
				pinnedOnly: opt(bool()),
			}),
			structuredOutputSchema: unknown(),
			execute: async ({ pinnedOnly }, _api, context) => {
				const cards = await withGenui(
					(remote, ctx) => remote.list({ pinnedOnly: pinnedOnly === true }, ctx),
					context,
				);
				return answered({
					cards: cards.map((c) => ({
						id: c.id,
						title: c.title,
						pinned: c.pinned,
						revision: c.revision,
						userDirty: c.userDirty,
						stateKeys: Object.keys(c.state),
						alert: c.alert
							? {
									when: c.alert.when,
									active: c.alert.active,
									acked: c.alert.acked,
									lastError: c.alert.lastError,
								}
							: null,
						updatedAt: c.updatedAt,
					})),
				} as JsonValue);
			},
		}),

		read: defineTool({
			name: agentTool(GenuiToolsKind.name, "read"),
			description:
				"Read a GenUI card's server-backed user state (and optionally its OpenUI source) by `id`, marking user updates as read.",
			parameters: obj({
				id: str({ min: 1, max: 80 }),
				includeSource: opt(bool()),
			}),
			structuredOutputSchema: unknown(),
			execute: async ({ id, includeSource }, _api, context) => {
				const card = await withGenui((remote, ctx) => remote.get({ id }, ctx), context);
				if (!card) {
					return answered({ ok: false, error: `Card "${id}" not found.` } as JsonValue);
				}
				if (card.userDirty) {
					await withGenui((remote, ctx) => remote.markRead({ id }, ctx), context);
				}
				return answered({
					ok: true,
					id: card.id,
					title: card.title,
					pinned: card.pinned,
					revision: card.revision,
					state: card.state,
					...(includeSource ? { source: card.source } : {}),
					updatedAt: card.updatedAt,
				} as JsonValue);
			},
		}),
	} satisfies Record<GenuiSwitch, ReturnType<typeof defineTool>>;
}

export default defineFacet((host, self) => {
	switchesTools(self, GenuiToolsKind, {
		description: `GenUI: direct-DOM OpenUI cards inline in chat and pinned in a live session pane, with dev-native & dashboard components (${COMPONENT_NAMES_LIST}), server-backed state, and live ${QUERY_TOOLS_SLASH} data.`,
		names: GENUI_SWITCHES,
		seed: "GenUI",
	});

	contribute(host, genuiPlugin.id("agent"), (own) => {
		const session = own.registry(WorkerRuntime).value.session;
		const settings = own.registry(SessionSettings);
		const toolsBySwitch = genuiTools(session);
		const remote = own.get(SessionGenui, { session });

		thingHarness(own, GenuiToolsKind, (things) => {
			const nearest = things.at(-1);
			if (nearest === undefined || !nearest.ref.granted.has("use")) return {};
			const disabled = nearest.ref.disabled;
			if (!disabled) return {};
			const off = disabled.value;
			const enabledTools = GENUI_SWITCHES.filter((name) => !off.includes(name)).map((name) => toolsBySwitch[name]);
			const canDrawOrPin = !off.includes("draw") || !off.includes("pin");
			return {
				tools: enabledTools,
				...managedPart(off),
				prompt: [
					...(canDrawOrPin
						? [
								section("genui-guide", ({ conversationId }) =>
									isMainConversation(settings.value, conversationKey(conversationId))
										? PROMPT_SUMMARY
										: undefined,
								),
							]
						: []),
					section("genui-pending", ({ conversationId }) => {
						if (!isMainConversation(settings.value, conversationKey(conversationId))) return undefined;
						const notice = (remote.pendingNotice?.value ?? "").trim();
						return notice || undefined;
					}),
				],
				again: againWhen([disabled], (now) => (now as readonly string[]).join(",")),
			};
		});
	});
});
