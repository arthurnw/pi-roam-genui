// Pure path-safety and media-kind helpers for LocalMedia, shared between worker validation and React view.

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
