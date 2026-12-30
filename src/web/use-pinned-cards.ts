// Shared hook subscribing to a session's pinned GenUI cards via SessionGenui.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { SessionGenui, type StoredCard } from "../../contract.ts";

const PINNED_SIGNAL_MEMBERS = ["signal", "pinnedCount", "alertCount"] as const;

export function usePinnedCards(session: SessionId) {
	const { overlap } = useAction();
	const hold = useHeld(SessionGenui, { session }, PINNED_SIGNAL_MEMBERS);
	const signal = hold.kind === "ready" ? hold.held.data.signal : null;
	const pinnedCount = hold.kind === "ready" ? hold.held.data.pinnedCount : 0;
	const alertCount = hold.kind === "ready" ? hold.held.data.alertCount : 0;
	const plain = hold.kind === "ready" ? hold.held.plain : undefined;

	const [cards, setCards] = useState<StoredCard[]>([]);
	const [loaded, setLoaded] = useState(false);

	const refresh = useCallback(async () => {
		if (!plain) return;
		const res = await overlap((ctx) => plain.list({ pinnedOnly: true }, ctx));
		if (res.kind === "done") {
			setCards(res.value);
		}
		setLoaded(true);
	}, [plain, overlap]);

	useEffect(() => {
		if (!plain) return;
		if (pinnedCount === 0 && alertCount === 0) {
			setCards((prev) => (prev.length === 0 ? prev : []));
			setLoaded(true);
			return;
		}
		if (signal?.revision !== undefined || signal === null) {
			void refresh();
		}
	}, [plain, signal, pinnedCount, alertCount, refresh]);

	return { hold, plain, cards, loaded, refresh };
}
