// Concise, on-demand OpenUI Lang + dev-native component + live Query guide for agents.
// Keeping the full catalog out of the base prompt saves tokens until the agent actually draws a card.

import { DEV_COMPONENT_SPECS } from "./dev-specs.ts";

export const PROMPT_SUMMARY = `## GenUI (anw__genui__tools)
Use interactive OpenUI cards when structured visuals beat prose (Mermaid diagrams, diffs, test/acceptance reports, quick \`Choices\` or weighted \`Decision\`, live git/file/session/terminal dashboards, \`Tabs\`/\`Accordion\`/\`Stat\`/\`KeyValue\`/\`Json\`, \`LocalMedia\`, forms, code tours).
- Inline cards appear right in the chat (\`draw\`); pinned cards live in the session's **Pinned Cards** pane (\`pin\` or \`draw({ pin: true })\`) — use pins sparingly for live monitors (e.g. CI, git status, active plan).
- Call \`guide({ parts: [...] })\` first for component signatures, dev components, and live \`Query()\` syntax.
- For architecture, dataflow, sequence, or state diagrams, use \`Mermaid(chart, title?)\` — NEVER fake flowcharts by stacking \`Card\`s with \`↓\` text arrows.
- Keep layouts compact and scannable: avoid unnecessary nested \`Card\`-inside-\`Card\` wrapping, and omit \`padding\`/\`gap\` (or use small 4px-step numbers like \`2\`–\`3\`, never pixel counts like \`12\` or \`16\`).
- Never collect passwords, API keys, or tokens in GenUI forms.
- All card state is server-backed across devices; you can update cards in place (\`update\`) and read user edits (\`read\` / \`list\`).
- Keep short answers in plain text. After calling \`draw\`, don't repeat the card's full content in prose.`;

const BASICS = `### OpenUI Lang basics
- One \`name = Expression\` per line. First line: \`root = Col([...])\`. Every defined name must be used.
- Args are positional in the order shown (\`null\` skips optional middle args; omit trailing optionals).
- \`$x = literal\` declares reactive user state (persisted to server!). Computed values use plain names without \`$\`.
- Expressions: \`+ - * / % == != > < >= <= && || ! a ? b : c\`, \`list[0]\`, \`row.field\`, \`rows.field\`.
- **Layout & density rules:**
  - \`gap\` and \`padding\` take **4px steps** (\`1=4px, 2=8px, 3=12px\`) — omit them for compact defaults; NEVER pass \`12\` or \`16\` thinking they are pixels!
  - Avoid unnecessary nested \`Card\`-inside-\`Card\` wrapping (inline cards already sit inside a framed card). Use \`Divider()\`, \`Row\`, \`Grid\`, or \`Table\` for structure.
  - For architecture, dataflow, sequence, state, or ER diagrams, ALWAYS use \`Mermaid(chart, title?)\` — NEVER stack \`Card\`s with literal \`↓\` text arrows between them.
- Core containers & text (always available):
  - \`Col([children], gap?, align?)\`, \`Row([children], gap?, align?:start|center|end|stretch, justify?:start|center|end|between, wrap?)\`
  - \`Card([children], variant?:outline|soft, gap?, padding?)\`, \`Grid([children], columns?, minChildWidth?, gap?)\`, \`Box([children], ...)\`
  - \`Title(text, size?:sm|md|lg|xl|2xl|3xl, color?)\`, \`Text(text, size?:xs|sm|md|lg, color?, weight?:normal|medium|semibold)\`
  - \`Caption(text, color?)\`, \`Label(text)\`, \`Badge(text, color?:neutral|info|success|warning|danger|purple|pink, icon?)\`, \`Divider()\`, \`Spacer()\`
  - \`Button(label, action?, variant?:solid|outline|soft|ghost, color?:primary|danger|success, size?:sm|md|lg, icon?, disabled?, block?)\`
- Actions:
  - \`@Set($v, value)\`, \`@Reset($v)\`, \`@ToAssistant("first-person message")\`, \`@OpenUrl(url)\`, \`Action([@Set(...), ...])\`
  - Pi Roam native actions: \`@OpenFile(path, line?)\`, \`@OpenChanges()\`, \`@Copy(text)\`
- Core helpers: \`@Each(list, "x", expr)\`, \`@Filter(rows, field, op, val)\`, \`@Sort(rows, field, asc|desc?)\`, \`@GroupBy(rows, key, field?, agg?)\`, \`@Format(n, number|currency|percent|compact?, decimals?)\`, \`@Round(n, decimals?)\`, \`@Sum(list)\`, \`@Count(list)\`, \`@Plural(n, word)\`.`;

const PARTS: Record<string, string> = {
	// Dev-native components
	Diff: `Diff(path, patch?, oldText?, newText?, title?)
  Unified code diff with Shiki syntax highlighting, +/- counts, and click-to-open in Pi Files/Changes.
  Provide \`patch\`, \`oldText\`+\`newText\`, OR omit all three to auto-load the live git patch from Pi's VCS remote.`,

	Tests: `Tests(title?, cases, summary?)
  Test run report with pass/fail/skip filter tabs, failures expanded first, and clickable file:line links.
  cases: [{ name, status: "pass"|"fail"|"skip", durationMs?, file?, line?, message?, suite? }]`,

	Acceptance: `Acceptance(title?, criteria)
  Proof-of-done checklist with status badges, notes, and clickable evidence file:line links.
  criteria: [{ label, status: "pass"|"fail"|"pending"|"blocked", note?, file?, line?, evidence? }]`,

	Decision: `Decision(title?, criteria, options, submitLabel?)
  Interactive weighted decision matrix. Users drag criterion weights (0-10) to re-rank options live, then click to send their pick.
  criteria: [{ key, label, weight? }]  (default weight 5)
  options: [{ id, label, summary?, scores: { [criterionKey]: 1..10 }, pros?, cons?, recommended? }]`,

	GitChanges: `GitChanges(title?, branch?, base?, files?, commits?)
  Branch/working-tree file changes with A/M/D/R badges, +/- counts, search filter, and click-to-open file or Changes pane.
  Pair with \`g = Query("git", {}, {branch: "", base: "", files: [], commits: []}, 10)\` to stay live automatically!
  files: [{ path, status: "added"|"modified"|"deleted"|"renamed"|"copied"|"typechange", added?, removed?, previous? }]`,

	Plan: `Plan(title?, steps, interactive?)
  Engineering plan / step tracker with progress bar, status icons, risk badges, and clickable file chips.
  steps: [{ id, title, status: "done"|"active"|"pending"|"blocked"|"skipped", note?, files?: [path], risk?: "low"|"medium"|"high" }]
  Set \`interactive: true\` to let the user toggle step statuses (persisted to server state).`,

	CodeTour: `CodeTour(title?, steps)
  Guided multi-file code walkthrough with step list, Prev/Next controls, line-numbered snippet, and "Open at line" link.
  steps: [{ title, file, startLine?, endLine?, note, code? }]
  If \`code\` is omitted, the component reads the live file range from Pi Files automatically!`,

	Mermaid: `Mermaid(chart, title?)
  Theme-aware SVG diagram rendered with Mermaid (light/dark + anw.themes), with crisp connectors, zoom controls, scroll on narrow viewports, and copy-source button.
  Use for ALL architecture, dataflow, sequence, state, ER, and class diagrams — NEVER fake flowcharts with stacked Cards and ↓ text arrows.
  Example:
    root = Col([diagram])
    diagram = Mermaid("flowchart TD\\n  A[Plugins] -->|contribute| B[Chord Registry]\\n  B -->|compose| C[Unified Rail]", "Registry flow")`,

	LocalMedia: `LocalMedia(path, caption?, alt?, kind?: "image" | "video")
  Safe local workspace or uploads image/video viewer served via Pi Files with lightbox preview for images.
  External URLs (http/https/data) are blocked — pass a relative or absolute local file path.`,

	Choices: `Choices(title?, options, multi?, submitLabel?, note?)
  Lightweight quick-pick single-or-multi choice card (simpler than weighted Decision) with Send and Add-to-draft buttons.
  options: ["Fast", "Thorough"] OR [{ id?, label, description?, badge?, recommended? }]`,

	SessionCard: `SessionCard(sessionId, title?, note?, status?, model?, folder?)
  Live sibling-session status card reading server Workspace metadata (never wakes idle workers) with Open navigation.`,

	Tabs: `Tabs(items, defaultTab?, title?)
  Compact tabbed container. items: [{ id?, label, badge?, content }] (content may be text or any OpenUI component).`,

	Accordion: `Accordion(items, multiple?)
  Collapsible disclosure sections. items: [{ id?, title, badge?, content, open? }] (content may be text or any OpenUI component).`,

	Stat: `Stat(label, value, delta?, trend?: "up"|"down"|"flat", sparkline?: [number], note?)
  Compact KPI/metric tile with optional delta badge, trend icon, and inline SVG sparkline. Pair with Grid([stat1, stat2, ...]).`,

	KeyValue: `KeyValue(items, title?, columns?: 1 | 2)
  Compact metadata key/value grid. items: [{ key, value, badge?, mono?, copyable? }]`,

	Json: `Json(data, title?, collapsed?, maxDepth?)
  Collapsible syntax-tinted JSON tree viewer with one-click Copy JSON.`,

	// Live host data queries
	Query: `### Live Host Data via OpenUI Query()
Syntax: \`ident = Query(toolName, args, defaults, refreshIntervalSec?)\` (plain identifier, NEVER \`$ident\`).
Refresh automatically polls every \`refreshIntervalSec\` seconds (recommended 5-30s for pinned monitors; omit for load-once).
Supported tools (all permission-scoped to this session):
1. \`Query("git", { scope?: "uncommitted" | "branch" }, { branch: "", base: "", files: [], commits: [] }, 10)\`
   Returns: \`{ ok, branch, base, root, files: [{ path, status, added, removed, previous? }], commits: [{ id, summary, author }] }\`
2. \`Query("file", { path: "relative/or/abs/path.json", parse?: "json" | "text" }, { ok: false, text: "", data: null }, 5)\`
   Reads a workspace or session scratch file via Pi Files. For \`.json\` (or \`parse: "json"\`), \`data\` holds the parsed JSON.
   Returns: \`{ ok, path, size, text, data, error? }\`
3. \`Query("session", {}, { model: "", location: "", mainStatus: "idle", subagents: [], totalCost: 0, totalTokens: 0 }, 5)\`
   Returns live session model, folder, main run status, active subagents (\`[{ name, status, model }]\`), and session spend/tokens.
4. \`Query("terminal", { window?: number | string, tailLines?: number, includeOutput?: boolean }, { ok: false, windows: [], activeWindow: null, output: "" }, 5)\`
   Reads live session terminals and optional ANSI-stripped snapshot output (default last 40 lines). Opt-in only; never wakes idle workers.

### Pinned Card Alerts (\`alertWhen\`)
Pass \`alertWhen\`, optional \`alertMessage\`, and \`alertIntervalSec\` (default 15s) to \`pin\`, \`draw({ pin: true })\`, or \`update\`.
- Expressions run in a safe zero-eval evaluator against the card's \`Query()\` identifiers and \`state\` (e.g. \`ci.data.status == "failed"\`, \`ci.data.failed > 0\`, \`git.files.length >= 10\`, \`ci.text contains "ERROR"\`).
- Operators: \`== != > >= < <= && || ! contains\`, parentheses, dot/index paths, \`.length\`.
- Edge-triggered: fires once when false→true (header badge, toast, banner inside pinned card; never wakes the agent), stays quiet after Dismiss until it clears and fires again.`,

	// General OpenUI components
	Table: `Table(columns, rows) — columns: ["Col A", "Col B"], rows: [[cell, ...]] (cells may be strings or components like Badge/Text).`,
	Chart: `Chart(type:"bar"|"line"|"area"|"pie"|"donut"|"scatter", rows, xKey?, [seriesKeys]?, format?:number|percent, stacked?, height?)`,
	Form: `Form([children]) — groups inputs; a Button with @ToAssistant(...) inside Form includes all field values.`,
	Slider: `Slider($v, min, max, step?, label?, unit?, marks?)`,
	SegmentedControl: `SegmentedControl($v, options, block?, onChange?, label?) — 2 to 4 options.`,
	RadioGroup: `RadioGroup($v, options, label?, variant?:list|pills|cards, rules?) — options: "text" or { value, label, description? }.`,
	Checkbox: `Checkbox($v, label, lineThrough?, rules?)`,
	Select: `Select($v, options, label?, placeholder?, rules?)`,
	Input: `Input($v, label?, type?:text|number, placeholder?, rules?)`,
	TextArea: `TextArea($v, label?, placeholder?, rows?, rules?)`,
	DatePicker: `DatePicker($v, label?, min?, max?, rules?)`,
	Timer: `Timer($seconds, label?)`,
	List: `List([ListItem(title, description?, iconOrShortText?, [children]?)], marker?:bullet|number|none, timeline?)`,
	Pressable: `Pressable([children], action, selected?, padding?, background?, radius?)`,
	Markdown: `Markdown(text)`,
	Code: `Code(code, language?)`,
	Math: `Math(tex, inline?) — rendered as native MathML.`,
	Quote: `Quote(text, cite?)`,
	Icon: `Icon(name, size?:sm|md|lg|xl, color?) — Lucide icon names.`,
	Link: `Link(text, url)`,
	Flashcard: `Flashcard(front, back, hint?)`,
	Svg: `Svg([shapes], viewBox, label, width?, height?) — Circle, Ellipse, Rect, Line, Path, Polyline, Polygon, SvgText, G.`,

	// Compact expression helper groups
	lists: `### List helpers (pure — wrap in @Set($list, ...) to mutate state)
- \`@Append(list, item)\`, \`@Prepend(list, item)\`, \`@Concat(a, b)\` — NEVER use \`list + [item]\`
- \`@Remove(list, item)\`, \`@RemoveAt(list, idx)\`, \`@Update(list, idx, val)\`, \`@Toggle(list, item)\`
- \`@Each(list, "x", expr)\`, \`@Filter(rows, field, op, val)\`, \`@Sort(rows, field, asc|desc?)\`
- \`@Includes(list, item)\`, \`@Find(rows, field, val)\`, \`@IndexOf(list, item)\`, \`@First(list)\`, \`@Last(list)\`
- \`@Take(list, n)\`, \`@Slice(list, start, end?)\`, \`@Unique(list)\`, \`@Reverse(list)\`, \`@Range(start, end, step?)\`, \`@Pick(rows, fields)\`, \`@Flatten(list)\`, \`@Chunk(list, size)\`, \`@Count(list)\``,

	stats: `### Stats & math helpers
- \`@Stats(nums)\`, \`@Sum(list)\`, \`@Avg(list)\`, \`@Min(list)\`, \`@Max(list)\`, \`@Percent(part, total)\`, \`@Change(prev, next)\`
- \`@GroupBy(rows, key, field?, agg?)\`, \`@Pivot(rows, rowKey, colKey, valField)\`, \`@Top(rows, field, n)\`, \`@Between(rows, field, min, max)\`
- \`@Bucket(nums, edges)\`, \`@Histogram(nums, bins?)\`, \`@Cumulative(nums)\`, \`@MovingAvg(nums, window)\`
- \`@Round(n, decimals?)\`, \`@Floor(n)\`, \`@Ceil(n)\`, \`@Abs(n)\`, \`@Clamp(n, min, max)\`, \`@Pow(a, b)\`, \`@Sqrt(n)\`, \`@Lerp(a, b, t)\`, \`@Allocate(total, weights)\`, \`@Payment(principal, rate, n)\`, \`@Convert(val, from, to)\``,

	dates: `### Date & duration helpers
- \`@Now()\`, \`@Today()\`, \`@FormatDate(date, style?)\`, \`@StartOf(date, unit)\`
- \`@AddDays(date, n)\`, \`@AddMonths(date, n)\`, \`@DaysBetween(a, b)\`, \`@MonthsBetween(a, b)\`, \`@Duration(ms)\``,

	text: `### Text & formatting helpers
- \`@Format(n, number|currency|percent|compact?, decimals?)\`, \`@Plural(n, word)\`, \`@Default(val, fallback)\`
- \`@Join(list, sep?)\`, \`@Split(str, sep)\`, \`@Replace(str, find, repl)\`, \`@Trim(str)\`, \`@Pad(str, len, ch?)\`
- \`@Upper(str)\`, \`@Lower(str)\`, \`@Capitalize(str)\`, \`@MixColor(a, b, ratio?)\``,
};

export const ALL_PART_NAMES = Object.keys(PARTS);
const DEV_PART_NAMES: readonly string[] = [...DEV_COMPONENT_SPECS.map((s) => s.name), "Query"];
const HELPER_PART_NAMES: readonly string[] = ["lists", "stats", "dates", "text"];

/** Returns true when a prompt section should be injected for `conversation` (main conversation only; skip subagents). */
export function isMainConversation(
	settings: { readonly known?: boolean; readonly main?: string } | undefined | null,
	conversation: string,
): boolean {
	if (!settings?.known) return true;
	return settings.main === conversation;
}

export function buildGuide(requestedParts?: readonly string[], options?: { readonly includeBasics?: boolean }): string {
	const includeBasics = options?.includeBasics ?? true;

	if (!requestedParts || requestedParts.length === 0) {
		const devSet = new Set(DEV_PART_NAMES);
		const helperSet = new Set(HELPER_PART_NAMES);
		const generalList = ALL_PART_NAMES.filter((p) => !devSet.has(p) && !helperSet.has(p));
		return [
			BASICS,
			"",
			`### Available parts (pass \`parts: [...]\` to \`guide\` for full signatures)`,
			`- **Dev-native & live data:** ${DEV_PART_NAMES.join(", ")}`,
			`- **Expression helpers:** ${HELPER_PART_NAMES.join(", ")}`,
			`- **General OpenUI:** ${generalList.join(", ")}`,
			"",
			`### Example (live GitChanges card)`,
			"```openui",
			`root = Col([changes])`,
			`g = Query("git", {scope: "uncommitted"}, {branch: "", base: "", files: [], commits: []}, 10)`,
			`changes = GitChanges("Working tree", g.branch, g.base, g.files, g.commits)`,
			"```",
		].join("\n");
	}

	const unknown: string[] = [];
	const sections: string[] = includeBasics ? [BASICS, ""] : [];
	const seen = new Set<string>();

	for (const raw of requestedParts) {
		const key = Object.keys(PARTS).find((k) => k.toLowerCase() === raw.trim().toLowerCase());
		if (!key) {
			unknown.push(raw);
			continue;
		}
		if (seen.has(key)) continue;
		seen.add(key);
		sections.push(PARTS[key]!);
	}

	if (unknown.length > 0) {
		sections.push("", `Unknown parts: ${unknown.join(", ")}. Available: ${ALL_PART_NAMES.join(", ")}`);
	}
	return sections.join("\n");
}
