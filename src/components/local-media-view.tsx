// Safe local workspace/uploads image & video viewer via Pi Files with lightbox preview.
// Blocks external URLs (http/https/data/javascript) so media stays strictly within the session's Pi Files permissions.

import { Film, Image as ImageIcon, Maximize2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { LocalMediaProps } from "../openui/dev-specs.ts";
import { inferLocalMediaKind, isSafeLocalMediaPath } from "../openui/local-media.ts";
import { useGenuiHost } from "../web/host-context.tsx";
import { FileLinkChip } from "./file-link-chip.tsx";

export { inferLocalMediaKind, isSafeLocalMediaPath } from "../openui/local-media.ts";

const UNSAFE_PATH_ERROR = "LocalMedia only accepts workspace or uploads file paths (external URLs are blocked).";

type MediaLoadState =
	| { readonly kind: "loading" }
	| { readonly kind: "ready"; readonly url: string }
	| { readonly kind: "error"; readonly message: string };

export function LocalMediaView(props: LocalMediaProps) {
	const { path, caption, alt, kind: explicitKind } = props;
	const host = useGenuiHost();
	const safePath = isSafeLocalMediaPath(path ?? "");
	const mediaKind = inferLocalMediaKind(path ?? "", explicitKind) ?? "image";

	const [loadState, setLoadState] = useState<MediaLoadState>(() =>
		safePath ? { kind: "loading" } : { kind: "error", message: UNSAFE_PATH_ERROR },
	);
	const [lightboxOpen, setLightboxOpen] = useState(false);

	useEffect(() => {
		setLightboxOpen(false);
		if (!safePath) {
			setLoadState({ kind: "error", message: UNSAFE_PATH_ERROR });
			return;
		}
		if (!host.readFileDownloadUrl) {
			setLoadState({ kind: "error", message: "Pi Files download access is unavailable in this view." });
			return;
		}
		let cancelled = false;
		setLoadState({ kind: "loading" });
		void host
			.readFileDownloadUrl(path)
			.then((resolved) => {
				if (cancelled) return;
				if (resolved) {
					setLoadState({ kind: "ready", url: resolved });
				} else {
					setLoadState({ kind: "error", message: `Could not load local media "${path}".` });
				}
			})
			.catch((err) => {
				if (!cancelled) {
					setLoadState({
						kind: "error",
						message: err instanceof Error ? err.message : `Could not load "${path}".`,
					});
				}
			});
		return () => {
			cancelled = true;
		};
	}, [path, safePath, host.readFileDownloadUrl]);

	useEffect(() => {
		if (!lightboxOpen) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") setLightboxOpen(false);
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [lightboxOpen]);

	const label = alt || caption || path;
	const readyUrl = loadState.kind === "ready" ? loadState.url : null;

	return (
		<div className="anw-genui-panel anw-genui-media">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					{mediaKind === "video" ? <Film size={13} /> : <ImageIcon size={13} />}
					<FileLinkChip file={path} />
				</div>
				{mediaKind === "image" && readyUrl ? (
					<button
						aria-label="Open image lightbox"
						className="anw-genui-mini-btn"
						onClick={() => setLightboxOpen(true)}
						title="Expand preview"
						type="button"
					>
						<Maximize2 size={12} />
						<span>Expand</span>
					</button>
				) : null}
			</div>

			{loadState.kind === "error" ? (
				<div className="anw-genui-error anw-genui-media-err">{loadState.message}</div>
			) : loadState.kind === "loading" ? (
				<div className="anw-genui-empty">Loading media…</div>
			) : mediaKind === "video" ? (
				<div className="anw-genui-media-frame">
					<video className="anw-genui-media-video" controls preload="metadata" src={loadState.url}>
						<track kind="captions" />
					</video>
				</div>
			) : (
				<div className="anw-genui-media-frame">
					<button
						aria-label={`Preview ${label}`}
						className="anw-genui-media-img-btn"
						onClick={() => setLightboxOpen(true)}
						type="button"
					>
						<img alt={label} className="anw-genui-media-img" src={loadState.url} />
					</button>
				</div>
			)}

			{caption ? <div className="anw-genui-media-caption">{caption}</div> : null}

			{lightboxOpen && readyUrl && typeof document !== "undefined"
				? createPortal(
						<div
							aria-label={label}
							aria-modal="true"
							className="anw-genui-lightbox"
							onClick={() => setLightboxOpen(false)}
							onKeyDown={(e) => {
								if (e.key === "Escape") setLightboxOpen(false);
							}}
							role="dialog"
						>
							<button
								aria-label="Close preview"
								className="anw-genui-lightbox-close"
								onClick={() => setLightboxOpen(false)}
								type="button"
							>
								<X size={18} />
							</button>
							{/* biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click closes; image click stops propagation */}
							<img
								alt={label}
								className="anw-genui-lightbox-img"
								onClick={(e) => e.stopPropagation()}
								src={readyUrl}
							/>
							{caption ? <div className="anw-genui-lightbox-caption">{caption}</div> : null}
						</div>,
						document.body,
					)
				: null}
		</div>
	);
}
