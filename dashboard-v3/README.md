# Waterfall 3.0 · Dashboard v0.7 (local)

Isolated frontend for **B Compact List · Dark/Plum**. Mock data only — does not touch Worker, D1, MCP, or v2.5 (`index.html` / `kanban.muki.work`).

## Run locally

```bash
cd dashboard-v3
npm install
npm run dev
```

Open: **http://127.0.0.1:5173/**

```bash
npm test    # state machine + URL guard
npm run build
```

## Layout

- `src/data/` — fixtures + types (safe example.com Resume URLs)
- `src/state/` — bucket state machine + store
- `src/components/` — MessageItem, FocusDetail, Roadmap, etc.
- `src/pages/` — Dashboard / Projects / Journal

Default dark theme; theme toggle for light. Refresh resets in-memory state.
