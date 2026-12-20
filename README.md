# PixelReplay — 16×16 Pixel Art Studio with Time-Lapse Replay

A pure Vanilla HTML, CSS, and JavaScript 16×16 pixel art studio built for **Script Wars 2026 (Task #02)**.

## Features
- **16×16 DOM Grid:** Built with CSS Grid (`repeat(16, 1fr)`) and parent-level **event delegation** (zero per-cell listeners).
- **Smooth Painting:** Click and click-and-drag support using Pointer Events, ending cleanly even if the pointer is released outside the grid.
- **Tools:** Brush, Eraser, custom `<input type="color">` picker, 10-color palette, and **Paint Bucket (Flood Fill)**.
- **Branching Undo/Redo:** Groups continuous drag strokes and supports `Ctrl+Z` / `Ctrl+Y`. Painting after an undo clears `redoStack`.
- **Time-Lapse Replay:** Replays your artwork stroke by stroke from a blank board at **1×, 2×, or 4×** speed while locking edits.
- **Persistence & Export:** Auto-saves to `localStorage` and includes a **Download PNG** button (`512×512`).

## README Questions

### Question 01
> *When I drag across 5 cells in one go, what exact data are you pushing to `undoStack`? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?*

When you release the pointer (`finishStroke()`), `recordAction(activeStroke)` pushes a **single array** (one grouped stroke) into `undoStack`. Each element in that array is an object:
`{ index, prevColor, newColor }`

If your mouse moves over the same cell twice during a single drag, `applyStrokeCell(index)` checks `activeStrokeCells.get(index)` (a `Map` keyed by cell index):
- If the cell was already visited during the current drag, it **keeps the original `prevColor`** and only updates `newColor` and the cell's visual color. It does **not** push a duplicate entry.

### Question 02
> *For the replay feature, are you reading from `undoStack` or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running.*

Replay reads directly from **`undoStack`** (`const steps = undoStack.flat();`) so it always reflects the exact active history without duplicating data.
- **If you change the speed mid-replay:** The `speedBtns` click listener updates the global `replaySpeed` variable immediately. Because `playNext()` computes `Math.max(8, baseDelayMs / replaySpeed)` on every tick, the new speed takes effect live on the very next pixel.
- **If you hit Clear Board mid-replay:** `clearBtn` calls `stopReplay(false)` first, which cancels the pending `setTimeout` via `clearTimeout(replayTimer)`, sets `isReplaying = false`, then wipes `board`, `undoStack`, and `redoStack`, re-renders the blank grid, and persists the cleared state to `localStorage`.

## Screenshots
*(Add your screenshot or short screen recording here before submitting)*

## Live Demo
- Deploy on GitHub Pages, Vercel, or Netlify and paste your live URL here.
