// Safe local workspace/uploads image & video viewer via Pi Files with lightbox preview.
// Blocks external URLs (http/https/data/javascript) so media stays strictly within the session's Pi Files permissions.

import { Film, Image as ImageIcon, Maximize2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { LocalMediaProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";
import { FileLinkChip } from "./file-link-chip.tsx";

const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "ogg"]);
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"]);
const BLOCKED_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function inferLocalMediaKind(filePath: string, explicit?: "image" | "video"): "image" | "video" | null {
	if (explicit) return explicit;
	const clean = filePath.split("?")[0]?.split("#")[0] ?? "";
	const ext = clean.includes(".") ? clean.slice(clean.lastIndexOf(".") + 1).toLowerCase() : "";
	if (VIDEO_EXTS.has(ext)) return "video";
	if (IMAGE_EXTS.has(ext)) return "image";
	return null;
}

export function isSafeLocalMediaPath(filePath: string): boolean {
	const trimmed = filePath.trim();
	if (!trimmed) return false;
	if (BLOCKED_SCHEME_RE.test(trimmed) || trimmed.startsWith("//")) return false;
	return true;
}

export function LocalMediaView(props: LocalMediaProps) {
	const { path, caption, alt, kind: explicitKind } = props;
	const host = useGenuiHost();
	const safePath = isSafeLocalMediaPath(path ?? "");
	const mediaKind = inferLocalMediaKind(path ?? "", explicitKind) ?? "image";

	const [url, setUrl] = useState<string | null>(null);
	const [loading, setLoading] = useState<boolean>(safePath);
	const [error, setError] = useState<string | null>(
		safePath ? null : "LocalMedia only accepts workspace or uploads file paths (external URLs are blocked).",
	);
	const [lightboxOpen, setLightboxOpen] = useState(false);

	useEffect(() => {
		if (!safePath) return;
		if (!host.readFileDownloadUrl) {
			setLoading(false);
			setError("Pi Files download access is unavailable in this view.");
			return;
		}
		let cancelled = false;
		setLoading(true);
		setError(null);
		void host
			.readFileDownloadUrl(path)
			.then((resolved) => {
				if (cancelled) return;
				if (resolved) {
					setUrl(resolved);
				} else {
					setError(`Could not load local media "${path}".`);
				}
			})
			.catch((err) => {
				if (!cancelled) {
					setError(err instanceof Error ? err.message : `Could not load "${path}".`);
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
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

	return (
		<div className="anw-genui-panel anw-genui-media">
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					{mediaKind === "video" ? <Film size={13} /> : <ImageIcon size={13} />}
					<FileLinkChip file={path} />
				</div>
				{mediaKind === "image" && url ? (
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

			{error ? (
				<div className="anw-genui-error anw-genui-media-err">{error}</div>
			) : loading || !url ? (
				<div className="anw-genui-empty">Loading media…</div>
			) : mediaKind === "video" ? (
				<div className="anw-genui-media-frame">
					<video className="anw-genui-media-video" controls preload="metadata" src={url}>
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
						<img alt={label} className="anw-genui-media-img" src={url} />
					</button>
				</div>
			)}

			{caption ? <div className="anw-genui-media-caption">{caption}</div> : null}

			{lightboxOpen && url && typeof document !== "undefined"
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
								src={url}
							/>
							{caption ? <div className="anw-genui-lightbox-caption">{caption}</div> : null}
						</div>,
						document.body,
					)
				: null}
		</div>
	);
}
