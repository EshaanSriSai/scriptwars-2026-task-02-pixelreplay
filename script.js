const GRID_SIZE = 16;
const TOTAL_CELLS = GRID_SIZE * GRID_SIZE;
const BLANK_COLOR = "#ffffff";
const STORAGE_KEY = "pixelreplay_state_v1";

const PALETTE = [
  "#0f0f0f", "#ffffff", "#ef4444", "#f97316", "#facc15",
  "#a3e635", "#16a34a", "#06b6d4", "#2563eb", "#7c3aed"
];

// State
let board = new Array(TOTAL_CELLS).fill(BLANK_COLOR);
let undoStack = [];
let redoStack = [];
let currentTool = "brush";
let currentColor = "#0f0f0f";

let isDrawing = false;
let activeStroke = null; // Array of { index, prevColor, newColor }
let activeStrokeCells = new Map(); // index -> { index, prevColor, newColor }

let isReplaying = false;
let replaySpeed = 1;
let replayTimer = null;

// DOM references
const gridEl = document.getElementById("pixel-grid");
const paletteGridEl = document.getElementById("palette-grid");
const colorPickerEl = document.getElementById("color-picker");
const undoBtn = document.getElementById("undo-btn");
const redoBtn = document.getElementById("redo-btn");
const clearBtn = document.getElementById("clear-btn");
const replayBtn = document.getElementById("replay-btn");
const exportBtn = document.getElementById("export-btn");
const statusPillEl = document.getElementById("status-pill");
const statusOutputEl = document.getElementById("status-output");
const strokeCountEl = document.getElementById("stroke-count");

const toolBtns = document.querySelectorAll(".tool-btn");
const speedBtns = document.querySelectorAll(".speed-btn");

// Build 16x16 DOM grid once
function buildGrid() {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < TOTAL_CELLS; i += 1) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.dataset.index = String(i);
    cell.setAttribute("role", "gridcell");
    fragment.appendChild(cell);
  }
  gridEl.appendChild(fragment);
}

// Build color palette swatches
function buildPalette() {
  PALETTE.forEach((hex) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch";
    btn.style.backgroundColor = hex;
    btn.dataset.color = hex;
    btn.setAttribute("aria-label", `Select color ${hex}`);
    if (hex === currentColor) btn.classList.add("selected");
    paletteGridEl.appendChild(btn);
  });
}

function updatePaletteUI() {
  paletteGridEl.querySelectorAll(".swatch").forEach((sw) => {
    sw.classList.toggle("selected", sw.dataset.color.toLowerCase() === currentColor.toLowerCase());
  });
  colorPickerEl.value = currentColor;
}

function renderBoard() {
  const cells = gridEl.children;
  for (let i = 0; i < TOTAL_CELLS; i += 1) {
    cells[i].style.backgroundColor = board[i];
  }
}

function setCellVisual(index, color) {
  board[index] = color;
  gridEl.children[index].style.backgroundColor = color;
}

function setStatus(message) {
  statusOutputEl.textContent = message;
}

function updateUI() {
  undoBtn.textContent = `UNDO (${undoStack.length})`;
  redoBtn.textContent = `REDO (${redoStack.length})`;
  undoBtn.disabled = isReplaying || undoStack.length === 0;
  redoBtn.disabled = isReplaying || redoStack.length === 0;
  replayBtn.disabled = isReplaying || undoStack.length === 0;
  exportBtn.disabled = isReplaying;
  strokeCountEl.textContent = `STROKES: ${undoStack.length}`;

  gridEl.classList.toggle("replaying", isReplaying);
  statusPillEl.textContent = isReplaying ? `REPLAY ${replaySpeed}×` : "READY";
  statusPillEl.classList.toggle("replaying", isReplaying);
}

// Persistence
function saveState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ board, undoStack, redoStack })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.board) && parsed.board.length === TOTAL_CELLS) {
      board = parsed.board;
    }
    if (Array.isArray(parsed.undoStack)) undoStack = parsed.undoStack;
    if (Array.isArray(parsed.redoStack)) redoStack = parsed.redoStack;
  } catch {
    // Start fresh if stored JSON is corrupted
  }
}

// History helpers
function recordAction(action) {
  if (!action || action.length === 0) return;
  undoStack.push(action);
  redoStack = []; // Clear redo branch on new edit
  saveState();
  updateUI();
}

function undo() {
  if (isReplaying || undoStack.length === 0) return;
  const action = undoStack.pop();
  redoStack.push(action);
  for (let i = action.length - 1; i >= 0; i -= 1) {
    setCellVisual(action[i].index, action[i].prevColor);
  }
  saveState();
  updateUI();
  setStatus("Undid last stroke.");
}

function redo() {
  if (isReplaying || redoStack.length === 0) return;
  const action = redoStack.pop();
  undoStack.push(action);
  for (let i = 0; i < action.length; i += 1) {
    setCellVisual(action[i].index, action[i].newColor);
  }
  saveState();
  updateUI();
  setStatus("Redid stroke.");
}

// Painting helpers
function getActivePaintColor() {
  return currentTool === "eraser" ? BLANK_COLOR : currentColor;
}

function applyStrokeCell(index) {
  const newColor = getActivePaintColor();
  const existing = activeStrokeCells.get(index);

  if (existing) {
    // Already touched in this drag: keep original prevColor, update newColor
    if (existing.newColor === newColor) return;
    existing.newColor = newColor;
    setCellVisual(index, newColor);
    return;
  }

  const prevColor = board[index];
  if (prevColor === newColor) return;

  const entry = { index, prevColor, newColor };
  activeStrokeCells.set(index, entry);
  activeStroke.push(entry);
  setCellVisual(index, newColor);
}

// Flood fill (Bucket tool) using iterative BFS
function floodFill(startIndex, targetColor, replacementColor) {
  if (targetColor === replacementColor) return [];
  const changes = [];
  const visited = new Set([startIndex]);
  const queue = [startIndex];

  while (queue.length > 0) {
    const idx = queue.shift();
    if (board[idx] !== targetColor) continue;

    changes.push({ index: idx, prevColor: targetColor, newColor: replacementColor });
    setCellVisual(idx, replacementColor);

    const row = Math.floor(idx / GRID_SIZE);
    const col = idx % GRID_SIZE;
    const neighbors = [];
    if (row > 0) neighbors.push(idx - GRID_SIZE);
    if (row < GRID_SIZE - 1) neighbors.push(idx + GRID_SIZE);
    if (col > 0) neighbors.push(idx - 1);
    if (col < GRID_SIZE - 1) neighbors.push(idx + 1);

    for (const n of neighbors) {
      if (!visited.has(n) && board[n] === targetColor) {
        visited.add(n);
        queue.push(n);
      }
    }
  }
  return changes;
}

function finishStroke() {
  if (!isDrawing) return;
  isDrawing = false;
  if (activeStroke && activeStroke.length > 0) {
    recordAction(activeStroke);
  }
  activeStroke = null;
  activeStrokeCells.clear();
}

// Replay mode (reads directly from undoStack)
function stopReplay(restoreFinalBoard = false) {
  if (replayTimer) {
    clearTimeout(replayTimer);
    replayTimer = null;
  }
  isReplaying = false;
  if (restoreFinalBoard) {
    renderBoard();
  }
  updateUI();
}

function startReplay() {
  if (isReplaying || undoStack.length === 0) return;

  isReplaying = true;
  updateUI();
  setStatus(`Replaying ${undoStack.length} stroke(s) at ${replaySpeed}× speed...`);

  // Flatten undoStack into chronological cell steps
  const steps = undoStack.flat();
  const cells = gridEl.children;
  for (let i = 0; i < TOTAL_CELLS; i += 1) {
    cells[i].style.backgroundColor = BLANK_COLOR;
  }

  let stepIndex = 0;
  function playNext() {
    if (!isReplaying) return;
    if (stepIndex >= steps.length) {
      stopReplay(true);
      setStatus("Replay complete!");
      return;
    }

    const step = steps[stepIndex];
    cells[step.index].style.backgroundColor = step.newColor;
    stepIndex += 1;

    const baseDelayMs = 60;
    replayTimer = setTimeout(playNext, Math.max(8, baseDelayMs / replaySpeed));
  }

  playNext();
}

// Export 16x16 artwork as a crisp 512x512 PNG
function exportToPng() {
  const scale = 32;
  const offscreen = document.createElement("canvas");
  offscreen.width = GRID_SIZE * scale;
  offscreen.height = GRID_SIZE * scale;
  const ctx = offscreen.getContext("2d");

  for (let i = 0; i < TOTAL_CELLS; i += 1) {
    const row = Math.floor(i / GRID_SIZE);
    const col = i % GRID_SIZE;
    ctx.fillStyle = board[i];
    ctx.fillRect(col * scale, row * scale, scale, scale);
  }

  const link = document.createElement("a");
  link.download = "pixel-replay-art.png";
  link.href = offscreen.toDataURL("image/png");
  link.click();
  setStatus("Exported pixel-replay-art.png!");
}

// Event delegation on parent 16x16 grid
gridEl.addEventListener("pointerdown", (e) => {
  if (isReplaying || e.button !== 0) return;
  const cell = e.target.closest(".cell");
  if (!cell) return;

  const index = Number(cell.dataset.index);

  if (currentTool === "fill") {
    const targetColor = board[index];
    const replacementColor = currentColor;
    const changes = floodFill(index, targetColor, replacementColor);
    recordAction(changes);
    setStatus(`Bucket filled ${changes.length} pixel(s).`);
    return;
  }

  isDrawing = true;
  activeStroke = [];
  activeStrokeCells.clear();
  applyStrokeCell(index);
});

gridEl.addEventListener("pointermove", (e) => {
  if (!isDrawing || isReplaying) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const cell = el?.closest?.(".cell");
  if (!cell || !gridEl.contains(cell)) return;
  applyStrokeCell(Number(cell.dataset.index));
});

// Stop cleanly even if mouse is released outside the grid
window.addEventListener("pointerup", finishStroke);
window.addEventListener("pointercancel", finishStroke);

// Palette & Color Picker
paletteGridEl.addEventListener("click", (e) => {
  const sw = e.target.closest(".swatch");
  if (!sw) return;
  currentColor = sw.dataset.color;
  if (currentTool === "eraser") {
    setTool("brush");
  }
  updatePaletteUI();
});

colorPickerEl.addEventListener("input", () => {
  currentColor = colorPickerEl.value;
  if (currentTool === "eraser") {
    setTool("brush");
  }
  updatePaletteUI();
});

// Tools
function setTool(tool) {
  currentTool = tool;
  toolBtns.forEach((btn) => {
    const active = btn.dataset.tool === tool;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

toolBtns.forEach((btn) => {
  btn.addEventListener("click", () => setTool(btn.dataset.tool));
});

// Speed buttons (changing speed mid-replay applies live on the very next tick)
speedBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    replaySpeed = Number(btn.dataset.speed);
    speedBtns.forEach((b) => b.classList.toggle("active", b === btn));
    if (isReplaying) {
      statusPillEl.textContent = `REPLAY ${replaySpeed}×`;
      setStatus(`Replay speed switched to ${replaySpeed}×.`);
    }
  });
});

// Action buttons
undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);
replayBtn.addEventListener("click", startReplay);
exportBtn.addEventListener("click", exportToPng);

clearBtn.addEventListener("click", () => {
  // Safely cancel any running replay first
  stopReplay(false);
  board = new Array(TOTAL_CELLS).fill(BLANK_COLOR);
  undoStack = [];
  redoStack = [];
  renderBoard();
  saveState();
  updateUI();
  setStatus("Board cleared.");
});

// Keyboard shortcuts: Ctrl+Z / Ctrl+Y
document.addEventListener("keydown", (e) => {
  if (isReplaying) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) {
      redo();
    } else {
      undo();
    }
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
  }
});

// Initialize
buildGrid();
buildPalette();
loadState();
renderBoard();
updatePaletteUI();
updateUI();
