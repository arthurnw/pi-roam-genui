# GenUI

Direct-DOM OpenUI generative UI plugin for Pi Roam.

## Features

- **Direct-DOM OpenUI (no iframe):** Renders OpenUI Lang cards natively in Pi Roam's theme using Elanor semantic tokens and CSP-safe `adoptedStyleSheets`.
- **Two surfaces, one engine:**
  - **Inline in transcript** via `entryRenderer` (`anw__genui__tools__draw`).
  - **Dedicated Pinned Cards pane** via `SessionParts` (`anw__genui__tools__pin`, or click **Pin** on any inline card).
- **7 Dev-Native Components:** `Diff`, `Tests`, `Acceptance`, `Decision` (weighted sliders + live re-ranking), `GitChanges`, `Plan`, and `CodeTour` — wired directly to Pi Roam's `FileLinks` and `Changes` pane.
- **3 Live Host Data Queries:** Native OpenUI `Query("git", ...)`, `Query("file", ...)`, and `Query("session", ...)` with optional polling intervals, scoped to the viewer's Pi Roam permissions.
- **Server-Backed State:** Persisted via Node 26 `node:sqlite` and synced live across devices via Chord's `SessionGenui` remote.

## Development

```sh
npm install --ignore-scripts
npm run build:openui
npm run check
npm test
```
