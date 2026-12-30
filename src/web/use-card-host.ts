// Host-action wiring, debounced persisted card state, and composer draft-mode hook for GenUI CardSurface.

import { type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { useAction, useHeld, useLinks } from "@earendil-works/pi-roam/v1/web";
import { FileLinkingContext } from "@earendil-works/pi-roam/v1/web/files";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { type ActionEvent, BuiltinActionType } from "../generated/openui-web.js";
import { GENUI_ACTION_NAMES } from "../openui/dev-specs.ts";
import { escapeLeadingSlash, extractFieldLabels, formatFormReply, safeWebUrl, statesEqual } from "./card-helpers.ts";
import { hasComposerDraft, insertComposerDraft, subscribeComposerDraft } from "./composer-bridge.ts";
import type { GenuiHostContextValue } from "./host-context.tsx";
import type { LiveToolsBundle } from "./live-tools.ts";

const NO_MEMBERS = [] as const;

export type UseCardHostParams = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly cardId: string;
	readonly source: string;
	readonly serverState: Record<string, unknown>;
	readonly onPersistState: (patch: Record<string, unknown>) => void;
	readonly onSubmitted: () => void;
	readonly liveTools: Pick<LiveToolsBundle, "readFileText" | "readFileDownloadUrl" | "readVcsPatch">;
};

export function useCardHost(params: UseCardHostParams) {
	const { session, conversation, cardId, source, serverState, onPersistState, onSubmitted, liveTools } = params;
	const { readFileText, readFileDownloadUrl, readVcsPatch } = liveTools;

	const { overlap } = useAction();
	const side = useSessionSide();
	const links = useLinks();
	const fileLinking = useContext(FileLinkingContext);
	const convHold = useHeld(AgentConversation, { session, conversation }, NO_MEMBERS);

	const [draftMode, setDraftMode] = useState(false);
	const [draftAdded, setDraftAdded] = useState(false);
	const [localState, setLocalState] = useState<Record<string, unknown>>(serverState);
	const [hydrateEpoch, setHydrateEpoch] = useState(0);

	const composerAvailable = useSyncExternalStore(
		subscribeComposerDraft,
		() => hasComposerDraft(session, conversation),
		() => false,
	);
	const fieldLabels = useMemo(() => extractFieldLabels(source), [source]);

	const localStateRef = useRef<Record<string, unknown>>(serverState);
	const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pendingPatchRef = useRef<Record<string, unknown>>({});

	// Only hydrate (and remount Renderer) when serverState actually differs from our current local state
	// (e.g., initial load from SQLite, agent `update({ state })`, or an edit from another device/tab).
	// Self-echoed saves from schedulePersist match localStateRef and never cause remount flicker.
	useEffect(() => {
		if (debounceRef.current !== null) return;
		if (statesEqual(serverState, localStateRef.current)) return;
		localStateRef.current = serverState;
		setLocalState(serverState);
		setHydrateEpoch((n) => n + 1);
	}, [serverState]);

	const schedulePersist = useCallback(
		(patch: Record<string, unknown>) => {
			const next = { ...localStateRef.current, ...patch };
			if (statesEqual(next, localStateRef.current)) return;
			localStateRef.current = next;
			setLocalState(next);
			pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
			if (debounceRef.current) clearTimeout(debounceRef.current);
			debounceRef.current = setTimeout(() => {
				const toSend = pendingPatchRef.current;
				pendingPatchRef.current = {};
				debounceRef.current = null;
				if (Object.keys(toSend).length > 0) {
					onPersistState(toSend);
				}
			}, 250);
		},
		[onPersistState],
	);

	useEffect(
		() => () => {
			if (debounceRef.current) clearTimeout(debounceRef.current);
			if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
		},
		[],
	);

	const openFile = useCallback(
		(filePath: string, line?: number, origin?: Element) => {
			fileLinking?.open(filePath, line, origin);
		},
		[fileLinking],
	);

	const openChanges = useCallback(() => {
		side?.open(ChangesPaneToken, conversation);
	}, [side, conversation]);

	const openTerminal = useCallback(
		(terminalId?: string) => {
			side?.open(TerminalsPane, terminalId as TerminalId | undefined);
		},
		[side],
	);

	const openSession = useCallback(
		(sessionId: string) => {
			links.open({ kind: "workspace", workspace: sessionId as WorkspaceId });
		},
		[links],
	);

	const copyText = useCallback(async (text: string): Promise<boolean> => {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			return false;
		}
	}, []);

	const sendToAgent = useCallback(
		async (text: string) => {
			if (convHold.kind !== "ready" || !convHold.held.can.send) return;
			const send = convHold.held.can.send;
			const safeText = escapeLeadingSlash(text);
			await overlap((ctx) => send.submit({ parts: [safeText], whenBusy: "steer", requestId: uuidv7() }, ctx));
		},
		[convHold, overlap],
	);

	const addToDraft = useCallback(
		(text: string): boolean => {
			const safeText = escapeLeadingSlash(text);
			const ok = insertComposerDraft(session, conversation, safeText);
			if (ok) {
				setDraftAdded(true);
				if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
				draftTimerRef.current = setTimeout(() => {
					draftTimerRef.current = null;
					setDraftAdded(false);
				}, 1800);
			}
			return ok;
		},
		[session, conversation],
	);

	const markSubmitted = useCallback(
		(summary: string) => {
			onSubmitted();
			schedulePersist({ __submitted: { summary, at: new Date().toISOString() } });
		},
		[onSubmitted, schedulePersist],
	);

	const handleAction = useCallback(
		(event: ActionEvent) => {
			const type = String(event.type);
			if (type === GENUI_ACTION_NAMES.openFile) {
				const p = typeof event.params?.path === "string" ? event.params.path : "";
				const line = typeof event.params?.line === "number" ? event.params.line : undefined;
				if (p) openFile(p, line);
				return;
			}
			if (type === GENUI_ACTION_NAMES.openChanges) {
				openChanges();
				return;
			}
			if (type === GENUI_ACTION_NAMES.copy) {
				const text = typeof event.params?.text === "string" ? event.params.text : "";
				if (text) void copyText(text);
				return;
			}
			if (type === BuiltinActionType.OpenUrl) {
				const url = safeWebUrl(event.params?.url);
				if (url) window.open(url, "_blank", "noopener,noreferrer");
				return;
			}
			if (type === BuiltinActionType.ContinueConversation) {
				const base = event.humanFriendlyMessage || "Submitted form";
				const formValues =
					event.formName && event.formState && typeof event.formState === "object"
						? (event.formState as Record<string, unknown>)
						: undefined;
				const text = formatFormReply(base, formValues, fieldLabels);
				if (draftMode && addToDraft(text)) {
					return;
				}
				void sendToAgent(text).then(() => {
					if (event.formName) {
						markSubmitted(base);
					}
				});
			}
		},
		[openFile, openChanges, copyText, sendToAgent, addToDraft, draftMode, fieldLabels, markSubmitted],
	);

	const hostValue = useMemo<GenuiHostContextValue>(
		() => ({
			session,
			conversation,
			cardId,
			cardState: localState,
			mergeCardState: schedulePersist,
			openFile,
			openChanges,
			openTerminal,
			openSession,
			readFileText,
			readFileDownloadUrl,
			readVcsPatch,
			sendToAgent,
			addToDraft: composerAvailable ? addToDraft : undefined,
			markSubmitted,
			copyText,
		}),
		[
			session,
			conversation,
			cardId,
			localState,
			schedulePersist,
			openFile,
			openChanges,
			openTerminal,
			openSession,
			readFileText,
			readFileDownloadUrl,
			readVcsPatch,
			sendToAgent,
			composerAvailable,
			addToDraft,
			markSubmitted,
			copyText,
		],
	);

	return {
		hostValue,
		localState,
		hydrateEpoch,
		schedulePersist,
		handleAction,
		copyText,
		composerAvailable,
		draftMode,
		setDraftMode,
		draftAdded,
	};
}
