// Host context exposed to all custom dev-native components rendered inside a GenUI card.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { createContext, useContext } from "react";

export type GenuiHostContextValue = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly cardId: string;
	readonly cardState: Record<string, unknown>;
	readonly mergeCardState: (patch: Record<string, unknown>) => void;
	readonly openFile: (filePath: string, line?: number, origin?: Element) => void;
	readonly openChanges: () => void;
	readonly openTerminal?: (terminalId?: string) => void;
	readonly openSession?: (sessionId: string) => void;
	readonly readFileText: (filePath: string) => Promise<string | null>;
	readonly readFileDownloadUrl?: (filePath: string) => Promise<string | null>;
	readonly readVcsPatch: (filePath: string) => Promise<string | null>;
	readonly sendToAgent: (text: string) => Promise<void>;
	readonly addToDraft?: (text: string) => boolean;
	readonly markSubmitted: (summary: string) => void;
	readonly copyText: (text: string) => Promise<boolean>;
};

export const GenuiHostContext = createContext<GenuiHostContextValue | null>(null);

export function useGenuiHost(): GenuiHostContextValue {
	const ctx = useContext(GenuiHostContext);
	if (!ctx) {
		throw new Error("useGenuiHost must be used inside a GenuiHostContext.Provider");
	}
	return ctx;
}
