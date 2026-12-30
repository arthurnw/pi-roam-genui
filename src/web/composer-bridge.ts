// Lightweight bridge connecting Pi Roam's composerPart ({ insert, focus }) to GenUI cards
// in the same session/conversation so forms & choice cards can offer an "Add to draft" path.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

export type ComposerDraftHandle = {
	readonly insert: (value: string) => void;
	readonly focus: () => void;
};

const handles = new Map<string, ComposerDraftHandle>();
const listeners = new Set<() => void>();

function makeKey(session: SessionId, conversation: ConversationKey): string {
	return `${session}:${conversation}`;
}

function notify(): void {
	for (const fn of listeners) fn();
}

export function registerComposerDraft(
	session: SessionId,
	conversation: ConversationKey,
	handle: ComposerDraftHandle,
): () => void {
	const key = makeKey(session, conversation);
	handles.set(key, handle);
	notify();
	return () => {
		if (handles.get(key) === handle) {
			handles.delete(key);
			notify();
		}
	};
}

export function hasComposerDraft(session: SessionId, conversation: ConversationKey): boolean {
	return handles.has(makeKey(session, conversation));
}

export function insertComposerDraft(session: SessionId, conversation: ConversationKey, text: string): boolean {
	const handle = handles.get(makeKey(session, conversation));
	if (!handle) return false;
	handle.insert(text);
	handle.focus();
	return true;
}

export function subscribeComposerDraft(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
