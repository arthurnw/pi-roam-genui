// Compact KPI/metric tile with optional delta badge, trend color, and inline SVG sparkline.

import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useMemo } from "react";
import type { StatProps } from "../openui/dev-specs.ts";

/** Build an SVG polyline `points` string for a numeric sparkline series inside width x height. */
export function buildSparklinePoints(values: readonly number[], width = 88, height = 26, pad = 2): string {
	if (values.length === 0) return "";
	if (values.length === 1) {
		const y = height / 2;
		return `${pad},${y} ${width - pad},${y}`;
	}
	const min = Math.min(...values);
	const max = Math.max(...values);
	const range = max - min || 1;
	const stepX = (width - pad * 2) / (values.length - 1);
	return values
		.map((v, idx) => {
			const x = pad + idx * stepX;
			const y = height - pad - ((v - min) / range) * (height - pad * 2);
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");
}

export function StatView(props: StatProps) {
	const { label, value, delta, trend = "flat", sparkline, note } = props;
	const points = useMemo(
		() => (Array.isArray(sparkline) && sparkline.length > 0 ? buildSparklinePoints(sparkline) : ""),
		[sparkline],
	);
	const trendClass = trend === "up" ? "is-up" : trend === "down" ? "is-down" : "is-flat";

	return (
		<div className="anw-genui-stat">
			<div className="anw-genui-stat-top">
				<span className="anw-genui-stat-label">{label}</span>
				{delta ? (
					<span className={`anw-genui-stat-delta ${trendClass}`}>
						{trend === "up" ? (
							<TrendingUp size={11} />
						) : trend === "down" ? (
							<TrendingDown size={11} />
						) : (
							<Minus size={11} />
						)}
						<span>{delta}</span>
					</span>
				) : null}
			</div>
			<div className="anw-genui-stat-main">
				<span className="anw-genui-stat-value">{String(value)}</span>
				{points ? (
					<svg
						aria-hidden="true"
						className={`anw-genui-sparkline ${trendClass}`}
						height="26"
						viewBox="0 0 88 26"
						width="88"
					>
						<polyline
							fill="none"
							points={points}
							stroke="currentColor"
							strokeLinecap="round"
							strokeWidth="1.75"
						/>
					</svg>
				) : null}
			</div>
			{note ? <div className="anw-genui-stat-note">{note}</div> : null}
		</div>
	);
}
