// سبورة شهاب — Main Whiteboard Controller
import { renderPage, getItemBounds } from './renderer.js';
import { recognizeSmartShape } from './smart-shapes.js';
import { compileMathExpression } from './math-parser.js';
import { MathInstruments } from './instruments.js';
import { loadExamQuestions, EXAM_SOURCES, renderQuestionCardToDataUrl } from './exams-loader.js';
import { saveLesson, listLessons, loadLesson, deleteLesson, exportCurrentPagePNG, exportLessonPDF, importPdfFileAsPages } from './storage.js';
import { SUPABASE_URL, SUPABASE_KEY, ALLOWED_UIDS, TeacherBroadcaster } from './realtime.js';
import { LessonRecorder } from './recorder.js';

const $ = (id) => document.getElementById(id);
const uid = () => 'i_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);

// ---- State ----
let supabaseClient = null;
let currentUser = null;
let broadcaster = null;
let recorder = null;
let instruments = null;

const state = {
  lessonId: 'lesson_' + Date.now(),
  lessonTitle: 'درس جديد',
  pages: [{ id: 'p_1', background: 'dark', bgImage: null, items: [] }],
  pageIndex: 0,
  undoStacks: [[]],
  redoStacks: [[]],

  tool: 'pen', // select | pen | smart | highlighter | eraser | shape | text
  eraserMode: 'stroke', // stroke | area
  shapeType: 'line', // line | arrow | rect | circle | tri_eq | tri_right | tri_iso | polygon
  polygonSides: 6,
  color: '#ffffff',
  width: 3.5,
  textSize: 26,

  view: { x: 0, y: 0, scale: 1 },
  selectedId: null,
  uiCollapsed: false,

  // Palm rejection: once a stylus/pen pointer is detected, ignore touch drawing for 10s
  penDetectedAt: 0,
  palmRejection: true
};

// Pointer tracking for drawing & pinch-zoom/pan
const activePointers = new Map();
let interaction = null; // { mode: 'draw'|'shape'|'erase_stroke'|'drag_item'|'resize_item'|'pan'|'pinch', ... }
let previewItem = null;
let lastLiveBroadcastAt = 0;

// ---- Helpers ----
function curPage() { return state.pages[state.pageIndex]; }
function curUndo() { return state.undoStacks[state.pageIndex] || (state.undoStacks[state.pageIndex] = []); }
function curRedo() { return state.redoStacks[state.pageIndex] || (state.redoStacks[state.pageIndex] = []); }

function pushHistory() {
  const snap = JSON.stringify({ background: curPage().background, items: curPage().items });
  const stack = curUndo();
  stack.push(snap);
  if (stack.length > 60) stack.shift();
  state.redoStacks[state.pageIndex] = [];
  updateUndoRedoButtons();
}

function undo() {
  const stack = curUndo();
  if (!stack.length) return;
  const current = JSON.stringify({ background: curPage().background, items: curPage().items });
  curRedo().push(current);
  const prev = JSON.parse(stack.pop());
  curPage().background = prev.background;
  curPage().items = prev.items;
  state.selectedId = null;
  updateUndoRedoButtons();
  requestRender();
  broadcaster?.sendSnapshot();
}

function redo() {
  const stack = curRedo();
  if (!stack.length) return;
  const current = JSON.stringify({ background: curPage().background, items: curPage().items });
  curUndo().push(current);
  const next = JSON.parse(stack.pop());
  curPage().background = next.background;
  curPage().items = next.items;
  state.selectedId = null;
  updateUndoRedoButtons();
  requestRender();
  broadcaster?.sendSnapshot();
}

function updateUndoRedoButtons() {
  $('btn-undo').disabled = curUndo().length === 0;
  $('btn-redo').disabled = curRedo().length === 0;
}

function toast(msg, type = 'info') {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show ' + type;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2800);
}

function screenToWorld(sx, sy) {
  return {
    x: (sx - state.view.x) / state.view.scale,
    y: (sy - state.view.y) / state.view.scale
  };
}

function worldToScreen(wx, wy) {
  return {
    x: wx * state.view.scale + state.view.x,
    y: wy * state.view.scale + state.view.y
  };
}

function resetView() {
  const canvas = $('board-canvas');
  state.view = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2, scale: 1 };
  updateZoomLabel();
  requestRender();
}

function updateZoomLabel() {
  $('btn-zoom-reset').textContent = Math.round(state.view.scale * 100) + '٪';
}

function updatePageUI() {
  $('page-indicator').textContent = `${state.pageIndex + 1} / ${state.pages.length}`;
  $('btn-prev-page').disabled = state.pageIndex === 0;
  $('btn-next-page').disabled = state.pageIndex >= state.pages.length - 1;
  $('btn-del-page').disabled = state.pages.length <= 1;
  $('lesson-title-btn').textContent = state.lessonTitle;
  updateUndoRedoButtons();
}

// ---- Canvas & Rendering ----
let renderPending = false;
function requestRender() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => {
    renderPending = false;
    const canvas = $('board-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    renderPage(ctx, canvas.clientWidth, canvas.clientHeight, curPage(), state.view, {
      selectedId: state.selectedId,
      previewItem,
      onAssetLoad: () => requestRender()
    });
  });
}

function resizeCanvas() {
  const canvas = $('board-canvas');
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const firstInit = canvas.width === 0 || (state.view.x === 0 && state.view.y === 0);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  if (firstInit) {
    state.view.x = w / 2;
    state.view.y = h / 2;
  }
  requestRender();
}

// ---- Hit Testing & Item Manipulation ----
function hitTestItem(wx, wy) {
  const items = curPage().items;
  const tol = 10 / state.view.scale;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    const b = getItemBounds(it);
    if (!b) continue;
    if (wx >= b.x - tol && wx <= b.x + b.width + tol && wy >= b.y - tol && wy <= b.y + b.height + tol) {
      return it;
    }
  }
  return null;
}

function isOnResizeHandle(item, wx, wy) {
  if (!item || (item.type !== 'image' && item.type !== 'plot')) return false;
  const b = getItemBounds(item);
  if (!b) return false;
  const tol = 18 / state.view.scale;
  return Math.abs(wx - (b.x + b.width)) <= tol && Math.abs(wy - (b.y + b.height)) <= tol;
}

function translateItem(item, dx, dy) {
  if (item.type === 'stroke') {
    for (const p of item.points) { p.x += dx; p.y += dy; }
  } else if (item.type === 'shape') {
    if (item.shape === 'custom_poly' && item.points) {
      for (const p of item.points) { p.x += dx; p.y += dy; }
    } else if (item.shape === 'arc') {
      item.cx += dx; item.cy += dy;
    } else {
      item.x1 += dx; item.y1 += dy; item.x2 += dx; item.y2 += dy;
    }
  } else {
    item.x += dx; item.y += dy;
  }
}

function deleteSelected() {
  if (!state.selectedId) return;
  pushHistory();
  curPage().items = curPage().items.filter(it => it.id !== state.selectedId);
  state.selectedId = null;
  updateSelectionBar();
  requestRender();
  broadcaster?.sendSnapshot();
}

function updateSelectionBar() {
  $('selection-bar').classList.toggle('hidden', !state.selectedId);
}

// ---- Pointer Events (Drawing, Palm Rejection, Pinch-Zoom & Pan) ----
function bindCanvasEvents() {
  const canvas = $('board-canvas');

  canvas.addEventListener('pointerdown', (e) => {
    closePopovers();

    // Detect pen/stylus for palm rejection
    if (e.pointerType === 'pen') {
      state.penDetectedAt = Date.now();
    }
    const isPalmTouch = state.palmRejection && e.pointerType === 'touch' && (Date.now() - state.penDetectedAt < 10000);

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    try { canvas.setPointerCapture(e.pointerId); } catch {}

    // Two-finger pinch-zoom & pan always works
    if (activePointers.size === 2) {
      previewItem = null;
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      interaction = {
        mode: 'pinch',
        startDist: dist || 1,
        startMid: mid,
        startView: { ...state.view }
      };
      return;
    }

    if (activePointers.size > 2) return;

    // Middle mouse or Spacebar or palm touch -> pan only
    if (e.button === 1 || isPalmTouch) {
      interaction = { mode: 'pan', lastX: e.clientX, lastY: e.clientY };
      return;
    }

    let sx = e.clientX, sy = e.clientY;
    // Ruler edge snap when using pen/smart/highlighter
    if (['pen', 'smart', 'highlighter'].includes(state.tool) && instruments) {
      const snapped = instruments.snapScreenPointToRuler(sx, sy);
      if (snapped) { sx = snapped.x; sy = snapped.y; }
    }
    const wpt = screenToWorld(sx, sy);

    if (state.tool === 'select') {
      const selItem = state.selectedId ? curPage().items.find(it => it.id === state.selectedId) : null;
      if (selItem && isOnResizeHandle(selItem, wpt.x, wpt.y)) {
        pushHistory();
        interaction = {
          mode: 'resize_item',
          item: selItem,
          startW: selItem.width,
          startH: selItem.height,
          startX: wpt.x,
          startY: wpt.y,
          aspect: selItem.width / (selItem.height || 1)
        };
        return;
      }
      const hit = hitTestItem(wpt.x, wpt.y);
      state.selectedId = hit ? hit.id : null;
      updateSelectionBar();
      requestRender();
      if (hit) {
        pushHistory();
        interaction = { mode: 'drag_item', item: hit, lastX: wpt.x, lastY: wpt.y };
      } else {
        interaction = { mode: 'pan', lastX: e.clientX, lastY: e.clientY };
      }
      return;
    }

    if (state.tool === 'text') {
      openTextModal(wpt.x, wpt.y);
      return;
    }

    if (state.tool === 'eraser' && state.eraserMode === 'stroke') {
      const hit = hitTestItem(wpt.x, wpt.y);
      interaction = { mode: 'erase_stroke', erasedAny: false };
      if (hit) {
        pushHistory();
        curPage().items = curPage().items.filter(it => it.id !== hit.id);
        interaction.erasedAny = true;
        requestRender();
      }
      return;
    }

    if (state.tool === 'shape') {
      previewItem = {
        id: uid(),
        type: 'shape',
        shape: state.shapeType,
        sides: state.polygonSides,
        x1: wpt.x, y1: wpt.y, x2: wpt.x, y2: wpt.y,
        color: state.color,
        width: state.width,
        opacity: 1
      };
      interaction = { mode: 'shape' };
      requestRender();
      return;
    }

    // Pen, Smart Pen, Highlighter, Area Eraser
    const isHL = state.tool === 'highlighter';
    const isAreaErase = state.tool === 'eraser' && state.eraserMode === 'area';
    previewItem = {
      id: uid(),
      type: 'stroke',
      color: isAreaErase ? '#000000' : state.color,
      width: isHL ? Math.max(18, state.width * 4.5) : isAreaErase ? Math.max(22, state.width * 5) : state.width,
      highlighter: isHL,
      eraserArea: isAreaErase,
      opacity: 1,
      points: [{ x: wpt.x, y: wpt.y, p: e.pressure || 0.5 }]
    };
    interaction = { mode: 'draw', smart: state.tool === 'smart' };
    requestRender();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (!interaction) return;

    if (interaction.mode === 'pinch' && activePointers.size === 2) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const ratio = dist / interaction.startDist;
      const nextScale = Math.max(0.25, Math.min(4, interaction.startView.scale * ratio));
      const worldMidX = (interaction.startMid.x - interaction.startView.x) / interaction.startView.scale;
      const worldMidY = (interaction.startMid.y - interaction.startView.y) / interaction.startView.scale;
      state.view.scale = nextScale;
      state.view.x = mid.x - worldMidX * nextScale;
      state.view.y = mid.y - worldMidY * nextScale;
      updateZoomLabel();
      requestRender();
      return;
    }

    if (interaction.mode === 'pan') {
      state.view.x += e.clientX - interaction.lastX;
      state.view.y += e.clientY - interaction.lastY;
      interaction.lastX = e.clientX;
      interaction.lastY = e.clientY;
      requestRender();
      return;
    }

    let sx = e.clientX, sy = e.clientY;
    if (interaction.mode === 'draw' && instruments) {
      const snapped = instruments.snapScreenPointToRuler(sx, sy);
      if (snapped) { sx = snapped.x; sy = snapped.y; }
    }
    const wpt = screenToWorld(sx, sy);

    if (interaction.mode === 'drag_item') {
      translateItem(interaction.item, wpt.x - interaction.lastX, wpt.y - interaction.lastY);
      interaction.lastX = wpt.x;
      interaction.lastY = wpt.y;
      requestRender();
      return;
    }

    if (interaction.mode === 'resize_item') {
      const dw = wpt.x - interaction.startX;
      const newW = Math.max(80, interaction.startW + dw);
      interaction.item.width = newW;
      interaction.item.height = newW / interaction.aspect;
      requestRender();
      return;
    }

    if (interaction.mode === 'erase_stroke') {
      const hit = hitTestItem(wpt.x, wpt.y);
      if (hit) {
        if (!interaction.erasedAny) pushHistory();
        curPage().items = curPage().items.filter(it => it.id !== hit.id);
        interaction.erasedAny = true;
        requestRender();
      }
      return;
    }

    if (interaction.mode === 'shape' && previewItem) {
      previewItem.x2 = wpt.x;
      previewItem.y2 = wpt.y;
      requestRender();
      return;
    }

    if (interaction.mode === 'draw' && previewItem) {
      const last = previewItem.points[previewItem.points.length - 1];
      if (Math.hypot(wpt.x - last.x, wpt.y - last.y) >= 1.5 / state.view.scale) {
        previewItem.points.push({ x: wpt.x, y: wpt.y, p: e.pressure || 0.5 });
        requestRender();
        // Throttle live stroke streaming
        if (broadcaster?.active && Date.now() - lastLiveBroadcastAt > 90) {
          lastLiveBroadcastAt = Date.now();
          broadcaster.sendLiveStroke(state.pageIndex, previewItem);
        }
      }
    }
  });

  const endPointer = (e) => {
    activePointers.delete(e.pointerId);
    if (!interaction) return;

    if (interaction.mode === 'draw' && previewItem) {
      let finalItem = previewItem;
      if (interaction.smart) {
        const recognized = recognizeSmartShape(previewItem.points, { color: state.color, width: state.width, opacity: 1 });
        if (recognized) {
          finalItem = { id: uid(), ...recognized };
          toast('تم تصحيح الشكل تلقائياً ✨');
        }
      }
      pushHistory();
      curPage().items.push(finalItem);
      previewItem = null;
      requestRender();
      broadcaster?.sendItemAdd(state.pageIndex, finalItem);
    } else if (interaction.mode === 'shape' && previewItem) {
      if (Math.hypot(previewItem.x2 - previewItem.x1, previewItem.y2 - previewItem.y1) > 4) {
        pushHistory();
        curPage().items.push(previewItem);
        broadcaster?.sendItemAdd(state.pageIndex, previewItem);
      }
      previewItem = null;
      requestRender();
    } else if (interaction.mode === 'drag_item' || interaction.mode === 'resize_item' || (interaction.mode === 'erase_stroke' && interaction.erasedAny)) {
      broadcaster?.sendSnapshot();
    }

    if (activePointers.size === 0) interaction = null;
  };

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  // Mouse wheel zoom
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const nextScale = Math.max(0.25, Math.min(4, state.view.scale * factor));
    const wx = (e.clientX - state.view.x) / state.view.scale;
    const wy = (e.clientY - state.view.y) / state.view.scale;
    state.view.scale = nextScale;
    state.view.x = e.clientX - wx * nextScale;
    state.view.y = e.clientY - wy * nextScale;
    updateZoomLabel();
    requestRender();
  }, { passive: false });
}

// ---- Tool & Popover UI ----
function setTool(tool) {
  state.tool = tool;
  if (tool !== 'select') {
    state.selectedId = null;
    updateSelectionBar();
  }
  document.querySelectorAll('.dock-btn[data-tool]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  $('board-canvas').style.cursor = tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
  requestRender();
}

function closePopovers() {
  document.querySelectorAll('.popover').forEach(p => p.classList.add('hidden'));
}

function togglePopover(id) {
  const target = $(id);
  const wasHidden = target.classList.contains('hidden');
  closePopovers();
  if (wasHidden) target.classList.remove('hidden');
}

function openModal(id) {
  closePopovers();
  $('more-sheet').classList.add('hidden');
  $(id).classList.remove('hidden');
}

function closeModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
}

// ---- Text Insert ----
let pendingTextPos = { x: 0, y: 0 };
function openTextModal(wx, wy) {
  pendingTextPos = { x: wx, y: wy };
  $('text-input').value = '';
  openModal('modal-text');
  setTimeout(() => $('text-input').focus(), 50);
}

function insertTextFromModal() {
  const txt = $('text-input').value.trim();
  if (!txt) { closeModals(); return; }
  const size = Number($('text-size').value) || 26;
  const item = {
    id: uid(),
    type: 'text',
    text: txt,
    x: pendingTextPos.x,
    y: pendingTextPos.y,
    color: state.color,
    fontSize: size
  };
  pushHistory();
  curPage().items.push(item);
  closeModals();
  setTool('select');
  state.selectedId = item.id;
  updateSelectionBar();
  requestRender();
  broadcaster?.sendItemAdd(state.pageIndex, item);
}

// ---- Function Plotter ----
const PLOT_COLORS = ['#38bdf8', '#f5c84c', '#fb7185', '#4ade80', '#c084fc'];
let plotFunctions = [{ expr: 'x^2 - 3x + 2', color: PLOT_COLORS[0] }];

function renderPlotFuncList() {
  const list = $('plot-func-list');
  list.innerHTML = plotFunctions.map((f, i) => `
    <div class="plot-row">
      <span class="plot-dot" style="background:${f.color}"></span>
      <input type="text" dir="ltr" class="plot-expr" data-i="${i}" value="${f.expr.replace(/"/g, '&quot;')}" placeholder="مثال: x^2 - 3x + 2 أو sin(x)">
      <button type="button" class="btn-icon plot-del" data-i="${i}" title="حذف">✕</button>
    </div>
  `).join('');
  list.querySelectorAll('.plot-expr').forEach(inp => {
    inp.addEventListener('input', () => { plotFunctions[Number(inp.dataset.i)].expr = inp.value; });
  });
  list.querySelectorAll('.plot-del').forEach(btn => {
    btn.addEventListener('click', () => {
      if (plotFunctions.length <= 1) return;
      plotFunctions.splice(Number(btn.dataset.i), 1);
      renderPlotFuncList();
    });
  });
}

function insertFunctionPlot() {
  const valid = [];
  for (const f of plotFunctions) {
    const expr = f.expr.trim();
    if (!expr) continue;
    try {
      compileMathExpression(expr);
      valid.push({ expr, color: f.color });
    } catch (err) {
      $('plot-error').textContent = `خطأ في الدالة "${expr}": ${err.message}`;
      return;
    }
  }
  if (!valid.length) {
    $('plot-error').textContent = 'أدخل دالة واحدة على الأقل.';
    return;
  }
  $('plot-error').textContent = '';
  const xMin = Number($('plot-xmin').value) || -8;
  const xMax = Number($('plot-xmax').value) || 8;
  const yMin = Number($('plot-ymin').value) || -6;
  const yMax = Number($('plot-ymax').value) || 6;
  const center = screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
  const w = Math.min(480, window.innerWidth - 40);
  const h = Math.round(w * 0.72);
  const item = {
    id: uid(),
    type: 'plot',
    x: center.x - w / 2,
    y: center.y - h / 2,
    width: w,
    height: h,
    xMin, xMax, yMin, yMax,
    functions: valid
  };
  pushHistory();
  curPage().items.push(item);
  closeModals();
  setTool('select');
  state.selectedId = item.id;
  updateSelectionBar();
  requestRender();
  broadcaster?.sendItemAdd(state.pageIndex, item);
  toast('تم إدراج الرسم البياني 📈');
}

// ---- KaTeX Equation Insert ----
function updateEquationPreview() {
  const latex = $('eq-input').value.trim();
  const prev = $('eq-preview');
  if (!latex) { prev.innerHTML = '<span class="muted">معاينة المعادلة تظهر هنا...</span>'; return; }
  if (window.katex) {
    try {
      window.katex.render(latex, prev, { displayMode: true, throwOnError: false });
      $('eq-error').textContent = '';
    } catch (e) {
      $('eq-error').textContent = e.message;
    }
  } else {
    prev.textContent = latex;
  }
}

// Convert rendered KaTeX into a clean PNG data URL (canvas-safe, crisp, transparent card)
async function renderLatexToImageDataUrl(latex, color) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-9999px;top:-9999px;padding:14px 22px;font-size:28px;display:inline-block;direction:ltr;';
  let mathMarkup = '';
  if (window.katex) {
    mathMarkup = window.katex.renderToString(latex, { displayMode: true, throwOnError: false, output: 'mathml' });
    box.innerHTML = mathMarkup;
  } else {
    box.textContent = latex;
    mathMarkup = box.textContent;
  }
  document.body.appendChild(box);
  const rect = box.getBoundingClientRect();
  const w = Math.max(140, Math.ceil(rect.width) + 28);
  const h = Math.max(68, Math.ceil(rect.height) + 20);
  document.body.removeChild(box);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <foreignObject width="100%" height="100%">
      <div xmlns="http://www.w3.org/1999/xhtml" dir="ltr" style="width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;background:rgba(19,24,62,0.94);border:1.5px solid rgba(245,200,76,0.58);border-radius:14px;color:${color};font-family:'Cambria Math','STIX Two Math','Times New Roman',serif;font-size:28px;box-sizing:border-box;padding:10px 18px;">
        ${mathMarkup}
      </div>
    </foreignObject>
  </svg>`;

  const svgDataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w * 2; c.height = h * 2;
      const ctx = c.getContext('2d');
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ dataUrl: c.toDataURL('image/png'), width: w, height: h });
    };
    img.onerror = () => {
      const c = document.createElement('canvas');
      c.width = 420; c.height = 90;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'rgba(19,24,62,0.92)';
      ctx.fillRect(0, 0, 420, 90);
      ctx.fillStyle = color;
      ctx.font = '700 24px serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(latex, 210, 45);
      resolve({ dataUrl: c.toDataURL('image/png'), width: 280, height: 60 });
    };
    img.src = svgDataUrl;
  });
}

async function insertEquation() {
  const latex = $('eq-input').value.trim();
  if (!latex) return;
  const color = state.color === '#0f1430' ? '#ffffff' : state.color;
  const { dataUrl, width, height } = await renderLatexToImageDataUrl(latex, color);
  const center = screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
  const item = {
    id: uid(),
    type: 'image',
    src: dataUrl,
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height
  };
  pushHistory();
  curPage().items.push(item);
  closeModals();
  setTool('select');
  state.selectedId = item.id;
  updateSelectionBar();
  requestRender();
  broadcaster?.sendItemAdd(state.pageIndex, item);
  toast('تم إدراج المعادلة ∑');
}

// ---- Exam Questions Picker ----
let loadedExamQuestions = [];
let selectedExamId = 'bab1';

async function openExamsModal() {
  openModal('modal-exams');
  await selectExamTab(selectedExamId);
}

async function selectExamTab(examId) {
  selectedExamId = examId;
  document.querySelectorAll('.exam-tab').forEach(b => b.classList.toggle('active', b.dataset.exam === examId));
  const listEl = $('exams-list');
  listEl.innerHTML = '<p class="muted" style="text-align:center;padding:1rem">جارٍ تحميل الأسئلة...</p>';
  try {
    loadedExamQuestions = await loadExamQuestions(examId);
    renderExamQuestionsList();
  } catch (e) {
    listEl.innerHTML = `<p class="err-msg">${e.message}</p>`;
  }
}

function renderExamQuestionsList() {
  const q = ($('exams-search').value || '').trim();
  const filtered = loadedExamQuestions.filter(item =>
    !q || item.q.includes(q) || (item.section && item.section.includes(q))
  );
  const listEl = $('exams-list');
  if (!filtered.length) {
    listEl.innerHTML = '<p class="muted" style="text-align:center;padding:1rem">لا توجد أسئلة مطابقة.</p>';
    return;
  }
  listEl.innerHTML = filtered.map(item => `
    <div class="exam-q-item">
      <div class="exam-q-meta">سؤال ${item.index} · ${item.section || ''}</div>
      <div class="exam-q-text">${item.q}</div>
      <div class="exam-q-opts">${(item.options || []).map((o, i) => `<span>(${['أ','ب','ج','د'][i]||i+1}) ${o}</span>`).join('')}</div>
      <button type="button" class="btn-gold btn-sm insert-q-btn" data-idx="${item.index}">إدراج في السبورة</button>
    </div>
  `).join('');
  const examMeta = EXAM_SOURCES.find(e => e.id === selectedExamId);
  listEl.querySelectorAll('.insert-q-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const qObj = loadedExamQuestions.find(x => x.index === Number(btn.dataset.idx));
      if (!qObj) return;
      const { dataUrl, width, height } = renderQuestionCardToDataUrl(examMeta?.title || '', qObj);
      const center = screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
      const maxW = Math.min(width, window.innerWidth - 36);
      const ratio = maxW / width;
      const item = {
        id: uid(),
        type: 'image',
        src: dataUrl,
        x: center.x - (width * ratio) / 2,
        y: center.y - (height * ratio) / 2,
        width: width * ratio,
        height: height * ratio
      };
      pushHistory();
      curPage().items.push(item);
      closeModals();
      setTool('select');
      state.selectedId = item.id;
      updateSelectionBar();
      requestRender();
      broadcaster?.sendItemAdd(state.pageIndex, item);
      toast('تم إدراج السؤال في السبورة 📝');
    });
  });
}

// ---- Lessons (IndexedDB) ----
async function openLessonsModal() {
  openModal('modal-lessons');
  $('lesson-name-input').value = state.lessonTitle;
  await refreshLessonsList();
}

async function refreshLessonsList() {
  const rows = await listLessons();
  const el = $('lessons-list');
  if (!rows.length) {
    el.innerHTML = '<p class="muted" style="text-align:center;padding:1rem">لا توجد دروس محفوظة بعد.</p>';
    return;
  }
  el.innerHTML = rows.map(r => `
    <div class="lesson-row">
      <div>
        <strong>${r.title || 'بدون عنوان'}</strong>
        <div class="muted">${(r.pages || []).length} صفحة · ${new Date(r.updatedAt).toLocaleString('ar-EG')}</div>
      </div>
      <div class="lesson-actions">
        <button type="button" class="btn-gold btn-sm l-open" data-id="${r.id}">فتح</button>
        <button type="button" class="btn-ghost btn-sm l-del" data-id="${r.id}">حذف</button>
      </div>
    </div>
  `).join('');
  el.querySelectorAll('.l-open').forEach(btn => {
    btn.addEventListener('click', async () => {
      const rec = await loadLesson(btn.dataset.id);
      if (!rec) return;
      state.lessonId = rec.id;
      state.lessonTitle = rec.title;
      state.pages = rec.pages.length ? rec.pages : [{ id: 'p_1', background: 'dark', bgImage: null, items: [] }];
      state.pageIndex = 0;
      state.undoStacks = state.pages.map(() => []);
      state.redoStacks = state.pages.map(() => []);
      state.selectedId = null;
      updatePageUI();
      closeModals();
      requestRender();
      broadcaster?.sendSnapshot();
      toast('تم فتح الدرس: ' + rec.title);
    });
  });
  el.querySelectorAll('.l-del').forEach(btn => {
    btn.addEventListener('click', async () => {
      await deleteLesson(btn.dataset.id);
      await refreshLessonsList();
      toast('تم حذف الدرس');
    });
  });
}

async function saveCurrentLesson() {
  const title = $('lesson-name-input').value.trim() || 'درس بدون عنوان';
  state.lessonTitle = title;
  await saveLesson({ id: state.lessonId, title, pages: state.pages });
  updatePageUI();
  await refreshLessonsList();
  toast('تم حفظ الدرس محلياً 💾');
}

// ---- Image & PDF Import ----
function handleImageFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxW = Math.min(460, window.innerWidth - 60);
      const scale = Math.min(1, maxW / img.width);
      const w = img.width * scale, h = img.height * scale;
      const center = screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
      const item = { id: uid(), type: 'image', src: reader.result, x: center.x - w / 2, y: center.y - h / 2, width: w, height: h };
      pushHistory();
      curPage().items.push(item);
      setTool('select');
      state.selectedId = item.id;
      updateSelectionBar();
      requestRender();
      broadcaster?.sendItemAdd(state.pageIndex, item);
      toast('تم إدراج الصورة 🖼️');
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

async function handlePdfFile(file) {
  if (!file) return;
  toast('جارٍ استيراد صفحات PDF...');
  try {
    const newPages = await importPdfFileAsPages(file);
    if (!newPages.length) { toast('الملف لا يحتوي على صفحات', 'err'); return; }
    const startIdx = state.pages.length;
    state.pages.push(...newPages);
    newPages.forEach(() => { state.undoStacks.push([]); state.redoStacks.push([]); });
    state.pageIndex = startIdx;
    updatePageUI();
    resetView();
    broadcaster?.sendSnapshot();
    toast(`تم استيراد ${newPages.length} صفحة من PDF 📄`);
  } catch (e) {
    toast(e.message || 'تعذر استيراد ملف PDF', 'err');
  }
}

// ---- Live Broadcast ----
function getBroadcastSnapshot() {
  return {
    lessonTitle: state.lessonTitle,
    pageIndex: state.pageIndex,
    totalPages: state.pages.length,
    page: curPage(),
    ts: Date.now()
  };
}

async function toggleLiveBroadcast() {
  if (!broadcaster) {
    if (!supabaseClient) { toast('البث المباشر يحتاج تسجيل دخول واتصال بالإنترنت', 'err'); return; }
    broadcaster = new TeacherBroadcaster(supabaseClient, {
      getSnapshot: getBroadcastSnapshot,
      onViewerCountChange: (count) => {
        $('live-viewers-count').textContent = String(count);
        $('top-live-count').textContent = String(count);
      },
      onStatus: (status, roomId) => {
        const isLive = status === 'live';
        $('btn-live').classList.toggle('is-live', isLive);
        $('live-badge').classList.toggle('hidden', !isLive);
        if (isLive && roomId) {
          const url = new URL('board-live.html?room=' + roomId, window.location.href).href;
          $('live-share-url').value = url;
          $('live-active-box').classList.remove('hidden');
          $('live-idle-box').classList.add('hidden');
        } else {
          $('live-active-box').classList.add('hidden');
          $('live-idle-box').classList.remove('hidden');
        }
      }
    });
  }
  openModal('modal-live');
}

// ---- Auth ----
function isAllowedUser(user) {
  return Boolean(user && ALLOWED_UIDS.includes(user.id));
}

function showBoardUI() {
  $('auth-screen').classList.add('hidden');
  $('board-app').classList.remove('hidden');
  resizeCanvas();
  updatePageUI();
}

function showAuthUI(msg = '') {
  $('board-app').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
  $('auth-msg').textContent = msg;
}

async function initAuth() {
  if (!window.supabase) {
    // Offline check: inspect cached Supabase session token in localStorage
    const offlineUid = getCachedOfflineUid();
    if (offlineUid && ALLOWED_UIDS.includes(offlineUid)) {
      showBoardUI();
      toast('وضع عدم الاتصال — الرسم والحفظ المحلي يعملان ✈️');
      return;
    }
    showAuthUI('تعذر تحميل مكتبة الدخول. تأكد من الاتصال بالإنترنت لتسجيل الدخول أول مرة.');
    return;
  }

  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session && session.user) {
      if (isAllowedUser(session.user)) {
        currentUser = session.user;
        showBoardUI();
        return;
      } else {
        await supabaseClient.auth.signOut();
        showAuthUI('عذراً، هذا الحساب غير مصرح له باستخدام سبورة شهاب.');
        return;
      }
    }
  } catch {
    const offlineUid = getCachedOfflineUid();
    if (offlineUid && ALLOWED_UIDS.includes(offlineUid)) {
      showBoardUI();
      toast('وضع عدم الاتصال — الرسم والحفظ المحلي يعملان ✈️');
      return;
    }
  }

  showAuthUI();
}

function getCachedOfflineUid() {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    if (!key) return null;
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed?.user?.id || null;
  } catch { return null; }
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  if (!supabaseClient) {
    $('auth-msg').textContent = 'لا يوجد اتصال بالإنترنت.';
    return;
  }
  $('auth-msg').textContent = 'جارٍ التحقق من البيانات...';
  const email = $('auth-email').value.trim();
  const password = $('auth-pass').value;
  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      $('auth-msg').textContent = 'بيانات الدخول غير صحيحة.';
      return;
    }
    if (!isAllowedUser(data.user)) {
      await supabaseClient.auth.signOut();
      $('auth-msg').textContent = 'عذراً، هذا الحساب غير مصرح له باستخدام سبورة شهاب.';
      return;
    }
    currentUser = data.user;
    $('auth-msg').textContent = '';
    showBoardUI();
  } catch {
    $('auth-msg').textContent = 'تعذر الاتصال، تأكد من الإنترنت وحاول مرة أخرى.';
  }
}

async function handleLogout() {
  await broadcaster?.stop();
  if (supabaseClient) await supabaseClient.auth.signOut();
  currentUser = null;
  showAuthUI('تم تسجيل الخروج.');
}

// ---- Wire Everything ----
function bindUI() {
  $('auth-form').addEventListener('submit', handleLoginSubmit);

  // Main bottom dock tools
  document.querySelectorAll('.dock-btn[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tool;
      if (t === 'shape') {
        setTool('shape');
        togglePopover('pop-shapes');
      } else if (t === 'eraser') {
        if (state.tool === 'eraser') togglePopover('pop-eraser');
        else setTool('eraser');
      } else {
        closePopovers();
        setTool(t);
      }
    });
  });

  $('btn-style').addEventListener('click', () => togglePopover('pop-style'));
  $('btn-more').addEventListener('click', () => {
    closePopovers();
    $('more-sheet').classList.toggle('hidden');
  });
  $('more-close').addEventListener('click', () => $('more-sheet').classList.add('hidden'));

  // Collapse toolbar toggle
  $('btn-collapse-ui').addEventListener('click', () => {
    state.uiCollapsed = !state.uiCollapsed;
    $('bottom-dock').classList.toggle('collapsed', state.uiCollapsed);
    $('btn-collapse-ui').textContent = state.uiCollapsed ? '⬆ إظهار' : '⬇ طي';
  });

  // Colors & thickness
  document.querySelectorAll('.color-swatch').forEach(sw => {
    sw.addEventListener('click', () => {
      state.color = sw.dataset.color;
      document.querySelectorAll('.color-swatch').forEach(x => x.classList.toggle('active', x === sw));
      $('style-color-dot').style.background = state.color;
    });
  });
  $('stroke-width').addEventListener('input', (e) => {
    state.width = Number(e.target.value);
    $('stroke-width-val').textContent = state.width + 'px';
  });

  // Eraser mode
  document.querySelectorAll('[data-eraser-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.eraserMode = btn.dataset.eraserMode;
      document.querySelectorAll('[data-eraser-mode]').forEach(b => b.classList.toggle('active', b === btn));
      setTool('eraser');
      closePopovers();
      toast(state.eraserMode === 'stroke' ? 'ممحاة العنصر الكامل' : 'ممحاة المسح الجزئي');
    });
  });

  // Shape picker
  document.querySelectorAll('[data-shape]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.shapeType = btn.dataset.shape;
      if (btn.dataset.sides) state.polygonSides = Number(btn.dataset.sides);
      document.querySelectorAll('[data-shape]').forEach(b => b.classList.toggle('active', b === btn));
      setTool('shape');
      closePopovers();
    });
  });

  // Top bar actions
  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);
  $('btn-zoom-reset').addEventListener('click', resetView);
  $('btn-del-selected').addEventListener('click', deleteSelected);

  // Pages
  $('btn-prev-page').addEventListener('click', () => {
    if (state.pageIndex > 0) {
      state.pageIndex--;
      state.selectedId = null;
      updatePageUI();
      requestRender();
      broadcaster?.sendSnapshot();
    }
  });
  $('btn-next-page').addEventListener('click', () => {
    if (state.pageIndex < state.pages.length - 1) {
      state.pageIndex++;
      state.selectedId = null;
      updatePageUI();
      requestRender();
      broadcaster?.sendSnapshot();
    }
  });
  $('btn-add-page').addEventListener('click', () => {
    const bg = curPage().background;
    state.pages.push({ id: 'p_' + Date.now(), background: bg, bgImage: null, items: [] });
    state.undoStacks.push([]);
    state.redoStacks.push([]);
    state.pageIndex = state.pages.length - 1;
    state.selectedId = null;
    updatePageUI();
    requestRender();
    broadcaster?.sendSnapshot();
    toast('تمت إضافة صفحة جديدة');
  });
  $('btn-del-page').addEventListener('click', () => {
    if (state.pages.length <= 1) return;
    state.pages.splice(state.pageIndex, 1);
    state.undoStacks.splice(state.pageIndex, 1);
    state.redoStacks.splice(state.pageIndex, 1);
    state.pageIndex = Math.max(0, state.pageIndex - 1);
    state.selectedId = null;
    updatePageUI();
    requestRender();
    broadcaster?.sendSnapshot();
  });

  // Backgrounds
  document.querySelectorAll('[data-bg]').forEach(btn => {
    btn.addEventListener('click', () => {
      pushHistory();
      curPage().background = btn.dataset.bg;
      if (btn.dataset.bg === 'white' && state.color === '#ffffff') {
        state.color = '#0f1430';
        $('style-color-dot').style.background = state.color;
      } else if (btn.dataset.bg !== 'white' && state.color === '#0f1430') {
        state.color = '#ffffff';
        $('style-color-dot').style.background = state.color;
      }
      document.querySelectorAll('[data-bg]').forEach(b => b.classList.toggle('active', b === btn));
      requestRender();
      broadcaster?.sendSnapshot();
    });
  });

  // Math Instruments
  instruments = new MathInstruments($('instruments-layer'), {
    screenToWorld,
    worldToScreen,
    getStyle: () => ({ color: state.color, width: state.width }),
    onAddArc: (arcShape) => {
      const item = { id: uid(), ...arcShape };
      pushHistory();
      curPage().items.push(item);
      requestRender();
      broadcaster?.sendItemAdd(state.pageIndex, item);
    }
  });

  document.querySelectorAll('[data-inst]').forEach(btn => {
    btn.addEventListener('click', () => {
      const active = instruments.toggle(btn.dataset.inst);
      btn.classList.toggle('active', active);
      $('more-sheet').classList.add('hidden');
    });
  });

  // Modals openers
  $('act-plot').addEventListener('click', () => { renderPlotFuncList(); openModal('modal-plot'); });
  $('act-eq').addEventListener('click', () => { updateEquationPreview(); openModal('modal-eq'); setTimeout(() => $('eq-input').focus(), 50); });
  $('act-exams').addEventListener('click', openExamsModal);
  $('act-lessons').addEventListener('click', openLessonsModal);
  $('lesson-title-btn').addEventListener('click', openLessonsModal);
  $('act-clear-page').addEventListener('click', () => {
    pushHistory();
    curPage().items = [];
    curPage().bgImage = null;
    state.selectedId = null;
    updateSelectionBar();
    $('more-sheet').classList.add('hidden');
    requestRender();
    broadcaster?.sendSnapshot();
    toast('تم مسح الصفحة الحالية');
  });

  // Image & PDF inputs
  $('act-img').addEventListener('click', () => { $('more-sheet').classList.add('hidden'); $('file-img').click(); });
  $('file-img').addEventListener('change', (e) => { handleImageFile(e.target.files[0]); e.target.value = ''; });
  $('act-pdf-in').addEventListener('click', () => { $('more-sheet').classList.add('hidden'); $('file-pdf').click(); });
  $('file-pdf').addEventListener('change', (e) => { handlePdfFile(e.target.files[0]); e.target.value = ''; });

  // Export PNG & PDF
  $('act-png').addEventListener('click', () => {
    $('more-sheet').classList.add('hidden');
    exportCurrentPagePNG($('board-canvas'), state.lessonTitle + '-p' + (state.pageIndex + 1));
    toast('تم حفظ الصورة PNG 📸');
  });
  $('act-pdf-out').addEventListener('click', async () => {
    $('more-sheet').classList.add('hidden');
    try {
      toast('جارٍ تجهيز ملف PDF...');
      await exportLessonPDF(state.pages, state.view, state.lessonTitle);
      toast('تم تصدير الدرس بصيغة PDF 📑');
    } catch (e) {
      toast(e.message, 'err');
    }
  });

  // Text modal
  $('btn-insert-text').addEventListener('click', insertTextFromModal);

  // Plot modal
  $('btn-add-func').addEventListener('click', () => {
    plotFunctions.push({ expr: '', color: PLOT_COLORS[plotFunctions.length % PLOT_COLORS.length] });
    renderPlotFuncList();
  });
  $('btn-insert-plot').addEventListener('click', insertFunctionPlot);

  // Equation modal
  $('eq-input').addEventListener('input', updateEquationPreview);
  document.querySelectorAll('.eq-chip').forEach(ch => {
    ch.addEventListener('click', () => {
      const inp = $('eq-input');
      const start = inp.selectionStart || inp.value.length;
      const snippet = ch.dataset.tex;
      inp.value = inp.value.slice(0, start) + snippet + inp.value.slice(inp.selectionEnd || start);
      inp.focus();
      updateEquationPreview();
    });
  });
  $('btn-insert-eq').addEventListener('click', insertEquation);

  // Exams modal
  document.querySelectorAll('.exam-tab').forEach(b => {
    b.addEventListener('click', () => selectExamTab(b.dataset.exam));
  });
  $('exams-search').addEventListener('input', renderExamQuestionsList);

  // Lessons modal
  $('btn-save-lesson').addEventListener('click', saveCurrentLesson);
  $('btn-new-lesson').addEventListener('click', () => {
    state.lessonId = 'lesson_' + Date.now();
    state.lessonTitle = 'درس جديد';
    state.pages = [{ id: 'p_1', background: 'dark', bgImage: null, items: [] }];
    state.pageIndex = 0;
    state.undoStacks = [[]];
    state.redoStacks = [[]];
    state.selectedId = null;
    updatePageUI();
    closeModals();
    requestRender();
    broadcaster?.sendSnapshot();
    toast('تم فتح درس جديد');
  });

  // Live broadcast modal
  $('btn-live').addEventListener('click', toggleLiveBroadcast);
  $('act-live').addEventListener('click', toggleLiveBroadcast);
  $('btn-start-live').addEventListener('click', async () => {
    try {
      $('live-err').textContent = '';
      await broadcaster.start();
      toast('البث المباشر يعمل الآن 🔴');
    } catch (e) {
      $('live-err').textContent = e.message || 'تعذر بدء البث';
    }
  });
  $('btn-stop-live').addEventListener('click', async () => {
    await broadcaster?.stop();
    toast('تم إيقاف البث المباشر');
  });
  $('btn-copy-live').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('live-share-url').value);
      toast('تم نسخ رابط البث 📋');
    } catch {
      $('live-share-url').select();
      document.execCommand('copy');
      toast('تم نسخ رابط البث 📋');
    }
  });

  // Recording
  recorder = new LessonRecorder($('board-canvas'), {
    onTick: (t) => { $('rec-timer').textContent = t; },
    onStateChange: (st, meta) => {
      $('rec-bar').classList.toggle('hidden', st === 'idle');
      $('btn-rec').classList.toggle('is-rec', st !== 'idle');
      $('btn-rec-pause').textContent = st === 'paused' ? '▶ استئناف' : '⏸ إيقاف مؤقت';
      if (st === 'recording' && meta) {
        toast(meta.hasAudio ? 'بدأ تسجيل الدرس مع الصوت 🎙️' : 'بدأ تسجيل السبورة (بدون ميكروفون) 🎥');
      }
    }
  });
  const startOrOpenRec = () => {
    $('more-sheet').classList.add('hidden');
    if (recorder.state === 'idle') recorder.start().catch(() => toast('المتصفح لا يدعم التسجيل المباشر', 'err'));
    else recorder.stop();
  };
  $('btn-rec').addEventListener('click', startOrOpenRec);
  $('act-rec').addEventListener('click', startOrOpenRec);
  $('btn-rec-pause').addEventListener('click', () => recorder.togglePause());
  $('btn-rec-stop').addEventListener('click', () => recorder.stop());

  // Logout
  $('act-logout').addEventListener('click', handleLogout);

  // Close modal buttons & backdrop
  document.querySelectorAll('.modal-close').forEach(b => b.addEventListener('click', closeModals));
  document.querySelectorAll('.modal').forEach(m => {
    m.addEventListener('click', (e) => { if (e.target === m) closeModals(); });
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (state.selectedId) { e.preventDefault(); deleteSelected(); } }
    if (e.key === 'Escape') { closeModals(); closePopovers(); $('more-sheet').classList.add('hidden'); }
  });

  window.addEventListener('resize', resizeCanvas);
}

// Register board-scoped offline service worker
function registerSW() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./board-sw.js', { scope: './' }).catch(() => {});
  }
}

// ---- Boot ----
bindUI();
bindCanvasEvents();
registerSW();
initAuth();
