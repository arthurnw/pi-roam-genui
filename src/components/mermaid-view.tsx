// Native Mermaid diagram component for anw.genui.
// Loads Mermaid CSP-safely from /_anw_genui/mermaid.min.js (reusing window.mermaid if already present),
// resolves Pi Roam / anw.themes semantic tokens to hex for Mermaid's theme engine,
// serializes Mermaid initialize+render calls, and provides zoom + horizontal scroll + copy controls.

import { Check, Copy, GitBranch, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { MERMAID_SCRIPT_PATH } from "../../routes.ts";
import type { MermaidProps } from "../openui/dev-specs.ts";
import { useGenuiHost } from "../web/host-context.tsx";
import { currentThemeSignature, subscribeThemeSignature } from "../web/theme.ts";

export interface GenuiMermaidApi {
	initialize(config: Record<string, unknown>): void;
	render(id: string, text: string): Promise<{ svg: string }>;
}

let mermaidLoadPromise: Promise<GenuiMermaidApi> | null = null;
let renderQueue: Promise<unknown> = Promise.resolve();

function loadGenuiMermaid(): Promise<GenuiMermaidApi> {
	if (typeof window === "undefined") {
		return Promise.reject(new Error("Mermaid requires a browser environment"));
	}
	const win = window as unknown as { mermaid?: GenuiMermaidApi };
	if (win.mermaid) return Promise.resolve(win.mermaid);

	if (!mermaidLoadPromise) {
		mermaidLoadPromise = new Promise<GenuiMermaidApi>((resolve, reject) => {
			const existing = document.querySelector<HTMLScriptElement>(`script[src="${MERMAID_SCRIPT_PATH}"]`);
			if (existing) {
				existing.addEventListener(
					"load",
					() => {
						if (win.mermaid) resolve(win.mermaid);
						else {
							existing.remove();
							reject(new Error("Mermaid did not initialize"));
						}
					},
					{ once: true },
				);
				existing.addEventListener(
					"error",
					() => {
						existing.remove();
						reject(new Error("Failed to load Mermaid script"));
					},
					{ once: true },
				);
				return;
			}
			const script = document.createElement("script");
			script.src = MERMAID_SCRIPT_PATH;
			script.async = true;
			script.onload = () => {
				if (win.mermaid) resolve(win.mermaid);
				else {
					script.remove();
					reject(new Error("Mermaid did not initialize"));
				}
			};
			script.onerror = () => {
				script.remove();
				reject(new Error("Failed to load Mermaid script"));
			};
			document.head.appendChild(script);
		}).catch((err) => {
			mermaidLoadPromise = null;
			throw err;
		});
	}
	return mermaidLoadPromise;
}

function enqueueRender<T>(task: () => Promise<T>): Promise<T> {
	const next = renderQueue.then(task, task);
	renderQueue = next.catch(() => {});
	return next;
}

function toHexByte(n: number): string {
	return Math.max(0, Math.min(255, Math.round(n)))
		.toString(16)
		.padStart(2, "0");
}

let sharedCanvasCtx: CanvasRenderingContext2D | null | undefined;

function getCanvasCtx(): CanvasRenderingContext2D | null {
	if (sharedCanvasCtx !== undefined) return sharedCanvasCtx;
	if (typeof document === "undefined") {
		sharedCanvasCtx = null;
		return null;
	}
	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	sharedCanvasCtx = canvas.getContext("2d", { willReadFrequently: true });
	return sharedCanvasCtx;
}

/** Resolve any CSS color expression (including var(), light-dark(), color-mix(), oklch()) to #rrggbb. */
function resolveCssHexColor(hostEl: HTMLElement | null, cssExpr: string, fallback: string): string {
	if (typeof document === "undefined") return fallback;
	const parent = hostEl ?? document.body ?? document.documentElement;
	if (!parent) return fallback;

	const probe = document.createElement("span");
	probe.style.position = "fixed";
	probe.style.visibility = "hidden";
	probe.style.pointerEvents = "none";
	probe.style.color = cssExpr;
	parent.appendChild(probe);
	const computed = getComputedStyle(probe).color.trim();
	probe.remove();

	if (!computed) return fallback;
	const rgbMatch = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(computed);
	if (rgbMatch) {
		return `#${toHexByte(Number(rgbMatch[1]))}${toHexByte(Number(rgbMatch[2]))}${toHexByte(Number(rgbMatch[3]))}`;
	}

	const ctx = getCanvasCtx();
	if (ctx) {
		ctx.clearRect(0, 0, 1, 1);
		ctx.fillStyle = "#000000";
		ctx.fillStyle = computed;
		ctx.fillRect(0, 0, 1, 1);
		const data = ctx.getImageData(0, 0, 1, 1).data;
		if ((data[3] ?? 0) > 0) {
			return `#${toHexByte(data[0] ?? 0)}${toHexByte(data[1] ?? 0)}${toHexByte(data[2] ?? 0)}`;
		}
	}
	return fallback;
}

function readFontFamily(hostEl: HTMLElement | null): string {
	if (typeof document === "undefined") return "sans-serif";
	const raw = getComputedStyle(hostEl ?? document.documentElement)
		.getPropertyValue("--semantic-typography-ui-primary-font-family")
		.trim();
	return raw || '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
}

function softenSvgCorners(rawSvg: string): string {
	// Strip Mermaid's inline <style> block: Pi Roam's strict CSP (`style-src 'self'`) blocks
	// inline <style> tags anyway, and genui.css provides theme-aware rules for all Mermaid SVG elements.
	const withoutInlineStyle = rawSvg.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
	return withoutInlineStyle.replace(
		/<rect\b([^>]*class="[^"]*(?:label-container|outer)[^"]*"[^>]*)>/g,
		(match, attrs: string) => {
			if (/\brx=/.test(attrs)) return match;
			return `<rect${attrs} rx="8" ry="8">`;
		},
	);
}

function cleanupMermaidOrphan(id: string): void {
	if (typeof document === "undefined") return;
	document.getElementById(`d${id}`)?.remove();
}

const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2] as const;

export function MermaidView(props: MermaidProps & { readonly loadMermaid?: () => Promise<GenuiMermaidApi> }) {
	const { chart, title, loadMermaid = loadGenuiMermaid } = props;
	const host = useGenuiHost();
	const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const panelRef = useRef<HTMLDivElement | null>(null);
	const themeSignature = useSyncExternalStore(subscribeThemeSignature, currentThemeSignature, () => "light");

	const [svg, setSvg] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [zoomIdx, setZoomIdx] = useState<number>(1);
	const [copied, setCopied] = useState(false);
	const [retryTick, setRetryTick] = useState(0);

	const trimmedChart = (chart ?? "").trim();
	const zoom = ZOOM_STEPS[zoomIdx] ?? 1;

	useEffect(() => {
		if (!trimmedChart) {
			setSvg(null);
			setError("Empty Mermaid diagram source.");
			return;
		}
		let cancelled = false;
		const isDark = themeSignature.startsWith("dark|");
		const el = panelRef.current;

		const canvasBg = resolveCssHexColor(
			el,
			"var(--semantic-color-background-canvas)",
			isDark ? "#14161b" : "#ffffff",
		);
		const nodeBg = resolveCssHexColor(
			el,
			"var(--semantic-color-background-surface, var(--semantic-color-background-canvas))",
			isDark ? "#1b1f27" : "#f8f9fb",
		);
		const clusterBg = resolveCssHexColor(
			el,
			"var(--semantic-color-background-fill-secondary)",
			isDark ? "#202530" : "#f1f3f6",
		);
		const primaryText = resolveCssHexColor(el, "var(--semantic-color-text-primary)", isDark ? "#e6e9ef" : "#181a1f");
		const secondaryText = resolveCssHexColor(
			el,
			"var(--semantic-color-text-secondary)",
			isDark ? "#9aa3b2" : "#5c6470",
		);
		const border = resolveCssHexColor(
			el,
			"var(--semantic-color-border-edge, var(--semantic-color-border-secondary))",
			isDark ? "#384152" : "#cfd5df",
		);
		const fontFamily = readFontFamily(el);

		const renderId = `genui_mmd_${uid}_${retryTick}_${Math.random().toString(36).slice(2, 7)}`;

		void enqueueRender(async () => {
			if (cancelled) return;
			let mermaid: GenuiMermaidApi;
			try {
				mermaid = await loadMermaid();
			} catch (loadErr) {
				if (!cancelled) {
					setSvg(null);
					setError(loadErr instanceof Error ? loadErr.message : "Could not load Mermaid renderer");
				}
				return;
			}
			if (cancelled) return;

			mermaid.initialize({
				startOnLoad: false,
				securityLevel: "strict",
				theme: "base",
				themeVariables: {
					darkMode: isDark,
					background: "transparent",
					fontFamily,
					fontSize: "13px",
					primaryColor: nodeBg,
					primaryTextColor: primaryText,
					primaryBorderColor: border,
					lineColor: secondaryText,
					secondaryColor: clusterBg,
					secondaryTextColor: primaryText,
					secondaryBorderColor: border,
					tertiaryColor: clusterBg,
					tertiaryTextColor: primaryText,
					tertiaryBorderColor: border,
					clusterBkg: clusterBg,
					clusterBorder: border,
					edgeLabelBackground: canvasBg,
					nodeBorder: border,
					mainBkg: nodeBg,
					textColor: primaryText,
					actorBkg: nodeBg,
					actorBorder: border,
					actorTextColor: primaryText,
					actorLineColor: secondaryText,
					signalColor: secondaryText,
					signalTextColor: primaryText,
					labelBoxBkgColor: clusterBg,
					labelBoxBorderColor: border,
					labelTextColor: primaryText,
					noteBkgColor: clusterBg,
					noteBorderColor: border,
					noteTextColor: primaryText,
				},
				themeCSS: `
					.node rect, .node .basic.label-container {
						rx: 8px;
						ry: 8px;
						stroke-width: 1.25px !important;
					}
					.cluster rect {
						rx: 10px;
						ry: 10px;
						stroke-width: 1.1px !important;
					}
					.edgePath .path, .flowchart-link {
						stroke-width: 1.4px !important;
					}
					.nodeLabel, .label {
						font-weight: 500;
					}
					.cluster-label .nodeLabel {
						font-weight: 600;
						font-size: 12px;
					}
				`,
				flowchart: {
					curve: "basis",
					padding: 12,
					nodeSpacing: 30,
					rankSpacing: 36,
					htmlLabels: true,
				},
			});

			try {
				const res = await mermaid.render(renderId, trimmedChart);
				if (!cancelled) {
					setSvg(softenSvgCorners(res.svg));
					setError(null);
				}
			} catch (renderErr) {
				cleanupMermaidOrphan(renderId);
				if (!cancelled) {
					setSvg(null);
					setError(renderErr instanceof Error ? renderErr.message : "Mermaid render failed");
				}
			}
		});

		return () => {
			cancelled = true;
		};
	}, [trimmedChart, uid, themeSignature, loadMermaid, retryTick]);

	const handleCopy = async () => {
		const ok = await host.copyText(trimmedChart);
		if (ok) {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		}
	};

	return (
		<div className="anw-genui-panel anw-genui-mermaid" ref={panelRef}>
			<div className="anw-genui-panel-header">
				<div className="anw-genui-panel-title-group">
					<GitBranch size={13} />
					<span className="anw-genui-panel-title">{title || "Diagram"}</span>
				</div>
				<div className="anw-genui-panel-actions">
					{svg ? (
						<div className="anw-genui-mermaid-zoom">
							<button
								aria-label="Zoom out"
								className="anw-genui-mini-btn"
								disabled={zoomIdx <= 0}
								onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
								title="Zoom out"
								type="button"
							>
								<ZoomOut size={12} />
							</button>
							<button
								aria-label="Reset zoom"
								className="anw-genui-mini-btn anw-genui-mermaid-zoom-label"
								onClick={() => setZoomIdx(1)}
								title="Reset zoom to 100%"
								type="button"
							>
								{Math.round(zoom * 100)}%
							</button>
							<button
								aria-label="Zoom in"
								className="anw-genui-mini-btn"
								disabled={zoomIdx >= ZOOM_STEPS.length - 1}
								onClick={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
								title="Zoom in"
								type="button"
							>
								<ZoomIn size={12} />
							</button>
						</div>
					) : null}
					{error ? (
						<button
							aria-label="Retry Mermaid render"
							className="anw-genui-mini-btn"
							onClick={() => {
								setError(null);
								setRetryTick((n) => n + 1);
							}}
							title="Retry Mermaid render"
							type="button"
						>
							<RotateCw size={12} />
							<span>Retry</span>
						</button>
					) : null}
					<button
						aria-label="Copy Mermaid source"
						className="anw-genui-mini-btn"
						onClick={() => void handleCopy()}
						title="Copy Mermaid source"
						type="button"
					>
						{copied ? <Check size={12} /> : <Copy size={12} />}
						<span>{copied ? "Copied" : "Source"}</span>
					</button>
				</div>
			</div>

			{error ? (
				<div className="anw-genui-mermaid-error-wrap">
					<div className="anw-genui-error">Mermaid diagram error: {error}</div>
					<pre className="anw-genui-mermaid-error-src">
						<code>{trimmedChart}</code>
					</pre>
				</div>
			) : !svg ? (
				<div className="anw-genui-empty">Rendering diagram…</div>
			) : (
				<div className={`anw-genui-mermaid-viewport ${zoom !== 1 ? "is-zoomed" : ""}`}>
					<div className="anw-genui-mermaid-canvas">
						<div
							className="anw-genui-mermaid-svg"
							// biome-ignore lint/security/noDangerouslySetInnerHtml: SVG rendered by Mermaid with securityLevel: "strict"
							dangerouslySetInnerHTML={{ __html: svg }}
							style={zoom !== 1 ? { zoom } : undefined}
						/>
					</div>
				</div>
			)}
		</div>
	);
}
