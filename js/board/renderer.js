// High-DPI 2D canvas renderer shared by Teacher Whiteboard and Live Student Viewer.
import { compileMathExpression } from './math-parser.js';

const imageCache = new Map();

export function getCachedImage(src, onLoad) {
  if (!src) return null;
  let entry = imageCache.get(src);
  if (!entry) {
    const img = new Image();
    entry = { img, loaded: false };
    img.onload = () => {
      entry.loaded = true;
      if (onLoad) onLoad();
    };
    img.src = src;
    imageCache.set(src, entry);
  }
  return entry.loaded ? entry.img : null;
}

export const BACKGROUNDS = {
  dark:  { bg: '#0f1430', grid: 'rgba(180, 195, 255, 0.10)', axis: 'rgba(245, 200, 76, 0.65)', text: 'rgba(227, 230, 255, 0.65)' },
  chalk: { bg: '#103126', grid: 'rgba(210, 255, 230, 0.10)', axis: 'rgba(245, 200, 76, 0.65)', text: 'rgba(225, 250, 235, 0.65)' },
  white: { bg: '#f8f9fc', grid: 'rgba(40, 60, 120, 0.12)',   axis: 'rgba(27, 31, 75, 0.72)',   text: 'rgba(27, 31, 75, 0.65)' },
  grid:  { bg: '#0f1430', grid: 'rgba(160, 185, 255, 0.15)', axis: 'rgba(245, 200, 76, 0.65)', text: 'rgba(227, 230, 255, 0.65)' },
  axes:  { bg: '#0f1430', grid: 'rgba(160, 185, 255, 0.13)', axis: 'rgba(245, 200, 76, 0.85)', text: 'rgba(245, 200, 76, 0.85)' }
};

export function drawBackground(ctx, width, height, bgMode, view) {
  const theme = BACKGROUNDS[bgMode] || BACKGROUNDS.dark;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const dpr = window.devicePixelRatio || 1;
  ctx.scale(dpr, dpr);

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  if (bgMode === 'grid' || bgMode === 'axes') {
    const step = 40 * view.scale;
    if (step >= 10) {
      const ox = (view.x % step + step) % step;
      const oy = (view.y % step + step) % step;
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = ox; x < width; x += step) {
        ctx.moveTo(x, 0); ctx.lineTo(x, height);
      }
      for (let y = oy; y < height; y += step) {
        ctx.moveTo(0, y); ctx.lineTo(width, y);
      }
      ctx.stroke();
    }
  }

  if (bgMode === 'axes') {
    const originX = view.x + width / 2 * 0 + 0; // world (0,0) -> screen (view.x, view.y)
    const sx = view.x;
    const sy = view.y;
    const unit = 40 * view.scale;

    ctx.strokeStyle = theme.axis;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, sy); ctx.lineTo(width, sy);
    ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
    ctx.stroke();

    // Axis arrows
    ctx.fillStyle = theme.axis;
    ctx.beginPath();
    ctx.moveTo(width - 4, sy); ctx.lineTo(width - 14, sy - 5); ctx.lineTo(width - 14, sy + 5); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sx, 4); ctx.lineTo(sx - 5, 14); ctx.lineTo(sx + 5, 14); ctx.closePath(); ctx.fill();

    // Tick numbers
    if (unit >= 18) {
      ctx.fillStyle = theme.text;
      ctx.font = '600 11px Tajawal, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const minI = Math.floor(-sx / unit) - 1;
      const maxI = Math.ceil((width - sx) / unit) + 1;
      for (let i = minI; i <= maxI; i++) {
        if (i === 0) continue;
        const px = sx + i * unit;
        ctx.fillText(String(i), px, sy + 5);
      }
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const minJ = Math.floor((sy - height) / unit) - 1;
      const maxJ = Math.ceil(sy / unit) + 1;
      for (let j = minJ; j <= maxJ; j++) {
        if (j === 0) continue;
        const py = sy - j * unit;
        ctx.fillText(String(j), sx - 6, py);
      }
      ctx.font = '800 13px Tajawal, sans-serif';
      ctx.fillText('س', width - 16, sy - 14);
      ctx.fillText('ص', sx + 18, 16);
    }
  }
  ctx.restore();
}

export function drawStroke(ctx, item) {
  const pts = item.points;
  if (!pts || pts.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = item.color || '#ffffff';
  ctx.globalAlpha = item.highlighter ? 0.34 : (item.opacity ?? 1);
  if (item.eraserArea) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
  }

  const baseW = item.width || 3;
  if (pts.length === 1) {
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, baseW / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Variable pressure strokes if pressure varies, else fast single smooth path
  const hasPressure = !item.highlighter && !item.eraserArea && pts.some(p => p.p && Math.abs(p.p - 0.5) > 0.08);
  if (!hasPressure) {
    ctx.lineWidth = baseW;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  } else {
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1], p1 = pts[i];
      const pr = ((p0.p || 0.5) + (p1.p || 0.5)) / 2;
      ctx.lineWidth = Math.max(1, baseW * (0.45 + pr * 1.1));
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawShape(ctx, item) {
  ctx.save();
  ctx.strokeStyle = item.color || '#f5c84c';
  ctx.lineWidth = item.width || 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = item.opacity ?? 1;

  const { x1, y1, x2, y2, shape } = item;
  const w = x2 - x1, h = y2 - y1;
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;

  ctx.beginPath();
  if (shape === 'line') {
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (shape === 'arrow') {
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.stroke();
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(12, (item.width || 3) * 4);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  } else if (shape === 'rect') {
    ctx.strokeRect(x1, y1, w, h);
  } else if (shape === 'circle') {
    ctx.ellipse(cx, cy, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape === 'tri_iso') {
    ctx.moveTo(cx, y1); ctx.lineTo(x2, y2); ctx.lineTo(x1, y2); ctx.closePath();
    ctx.stroke();
  } else if (shape === 'tri_right') {
    ctx.moveTo(x1, y1); ctx.lineTo(x1, y2); ctx.lineTo(x2, y2); ctx.closePath();
    ctx.stroke();
    // right-angle mark
    const m = Math.min(16, Math.abs(w) * 0.2, Math.abs(h) * 0.2);
    const sx = w >= 0 ? 1 : -1, sy = h >= 0 ? -1 : 1;
    ctx.strokeRect(x1, y2 + sy * m, sx * m, -sy * m);
  } else if (shape === 'tri_eq') {
    const side = Math.max(Math.abs(w), Math.abs(h));
    const triH = side * Math.sqrt(3) / 2;
    const dirY = h >= 0 ? 1 : -1;
    ctx.moveTo(cx, y1);
    ctx.lineTo(cx + side / 2, y1 + dirY * triH);
    ctx.lineTo(cx - side / 2, y1 + dirY * triH);
    ctx.closePath();
    ctx.stroke();
  } else if (shape === 'polygon') {
    const sides = item.sides || 6;
    const rx = Math.abs(w) / 2, ry = Math.abs(h) / 2;
    for (let i = 0; i < sides; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
      const px = cx + rx * Math.cos(a), py = cy + ry * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (shape === 'custom_poly' && Array.isArray(item.points) && item.points.length >= 2) {
    ctx.moveTo(item.points[0].x, item.points[0].y);
    for (let i = 1; i < item.points.length; i++) ctx.lineTo(item.points[i].x, item.points[i].y);
    ctx.closePath();
    ctx.stroke();
  } else if (shape === 'arc') {
    ctx.arc(item.cx, item.cy, item.r, item.startAngle, item.endAngle, !!item.ccw);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawFunctionPlot(ctx, item) {
  const { x, y, width, height, xMin = -8, xMax = 8, yMin = -6, yMax = 6, functions = [] } = item;
  ctx.save();
  // Card frame
  ctx.fillStyle = 'rgba(13, 18, 46, 0.90)';
  ctx.strokeStyle = 'rgba(245, 200, 76, 0.45)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x, y, width, height, 14);
  ctx.fill();
  ctx.stroke();

  const pad = 28;
  const px = x + pad, py = y + pad, pw = width - pad * 2, ph = height - pad * 2 - 22;
  const toSX = (vx) => px + ((vx - xMin) / (xMax - xMin)) * pw;
  const toSY = (vy) => py + ph - ((vy - yMin) / (yMax - yMin)) * ph;

  ctx.save();
  ctx.beginPath();
  ctx.rect(px, py, pw, ph);
  ctx.clip();

  // Grid
  ctx.strokeStyle = 'rgba(180, 195, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = Math.ceil(xMin); gx <= Math.floor(xMax); gx++) {
    const sx = toSX(gx);
    ctx.moveTo(sx, py); ctx.lineTo(sx, py + ph);
  }
  for (let gy = Math.ceil(yMin); gy <= Math.floor(yMax); gy++) {
    const sy = toSY(gy);
    ctx.moveTo(px, sy); ctx.lineTo(px + pw, sy);
  }
  ctx.stroke();

  // Axes
  ctx.strokeStyle = 'rgba(245, 200, 76, 0.78)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  if (yMin <= 0 && yMax >= 0) {
    const sy0 = toSY(0);
    ctx.moveTo(px, sy0); ctx.lineTo(px + pw, sy0);
  }
  if (xMin <= 0 && xMax >= 0) {
    const sx0 = toSX(0);
    ctx.moveTo(sx0, py); ctx.lineTo(sx0, py + ph);
  }
  ctx.stroke();

  // Axis ticks
  ctx.fillStyle = 'rgba(227, 230, 255, 0.75)';
  ctx.font = '600 10px Tajawal, sans-serif';
  const sy0 = (yMin <= 0 && yMax >= 0) ? toSY(0) : py + ph - 10;
  const sx0 = (xMin <= 0 && xMax >= 0) ? toSX(0) : px + 14;
  ctx.textAlign = 'center';
  const stepX = Math.max(1, Math.round((xMax - xMin) / 10));
  for (let gx = Math.ceil(xMin); gx <= Math.floor(xMax); gx += stepX) {
    if (gx === 0) continue;
    ctx.fillText(String(gx), toSX(gx), Math.min(py + ph - 12, sy0 + 4));
  }
  ctx.textAlign = 'right';
  const stepY = Math.max(1, Math.round((yMax - yMin) / 8));
  for (let gy = Math.ceil(yMin); gy <= Math.floor(yMax); gy += stepY) {
    if (gy === 0) continue;
    ctx.fillText(String(gy), Math.max(px + 20, sx0 - 4), toSY(gy) + 3);
  }

  // Curves
  const samples = Math.min(600, Math.max(240, Math.round(pw * 1.5)));
  for (const f of functions) {
    let fn;
    try { fn = compileMathExpression(f.expr); } catch { continue; }
    ctx.strokeStyle = f.color || '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    let drawing = false;
    let prevY = null;
    for (let i = 0; i <= samples; i++) {
      const vx = xMin + (i / samples) * (xMax - xMin);
      const vy = fn(vx);
      if (!Number.isFinite(vy) || Math.abs(vy) > 1e5) {
        drawing = false; prevY = null; continue;
      }
      const sx = toSX(vx), sy = toSY(vy);
      // Break on vertical asymptote jump
      if (prevY !== null && Math.abs(sy - prevY) > ph * 0.85) {
        drawing = false;
      }
      if (!drawing) {
        ctx.moveTo(sx, sy);
        drawing = true;
      } else {
        ctx.lineTo(sx, sy);
      }
      prevY = sy;
    }
    ctx.stroke();
  }
  ctx.restore();

  // Legend bar at bottom of plot card
  ctx.font = '700 12px Cairo, Tajawal, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let lx = x + 14;
  const ly = y + height - 15;
  for (const f of functions) {
    const label = 'f(x) = ' + f.expr;
    ctx.fillStyle = f.color || '#38bdf8';
    ctx.beginPath();
    ctx.arc(lx + 5, ly, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4f5ff';
    ctx.fillText(label, lx + 14, ly);
    lx += ctx.measureText(label).width + 28;
    if (lx > x + width - 40) break;
  }
  ctx.restore();
}

export function drawText(ctx, item) {
  ctx.save();
  ctx.fillStyle = item.color || '#ffffff';
  const size = item.fontSize || 24;
  ctx.font = `700 ${size}px Cairo, Tajawal, sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.direction = 'rtl';
  const lines = String(item.text || '').split('\n');
  const lineH = size * 1.4;
  lines.forEach((line, idx) => {
    ctx.fillText(line, item.x, item.y + idx * lineH);
  });
  ctx.restore();
}

export function drawImageItem(ctx, item, onAssetLoad) {
  const img = getCachedImage(item.src, onAssetLoad);
  ctx.save();
  if (img) {
    ctx.drawImage(img, item.x, item.y, item.width, item.height);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeStyle = 'rgba(245,200,76,0.4)';
    ctx.strokeRect(item.x, item.y, item.width, item.height);
    ctx.fillRect(item.x, item.y, item.width, item.height);
  }
  ctx.restore();
}

export function getItemBounds(item) {
  if (!item) return null;
  if (item.type === 'stroke') {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of item.points || []) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (!Number.isFinite(minX)) return null;
    const pad = (item.width || 3) + 4;
    return { x: minX - pad, y: minY - pad, width: (maxX - minX) + pad * 2, height: (maxY - minY) + pad * 2 };
  }
  if (item.type === 'shape') {
    if (item.shape === 'custom_poly' && item.points) {
      const xs = item.points.map(p => p.x), ys = item.points.map(p => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      return { x: minX - 6, y: minY - 6, width: maxX - minX + 12, height: maxY - minY + 12 };
    }
    if (item.shape === 'arc') {
      return { x: item.cx - item.r - 6, y: item.cy - item.r - 6, width: item.r * 2 + 12, height: item.r * 2 + 12 };
    }
    const minX = Math.min(item.x1, item.x2), minY = Math.min(item.y1, item.y2);
    return { x: minX - 6, y: minY - 6, width: Math.abs(item.x2 - item.x1) + 12, height: Math.abs(item.y2 - item.y1) + 12 };
  }
  if (item.type === 'text') {
    const size = item.fontSize || 24;
    const lines = String(item.text || '').split('\n');
    const maxLen = Math.max(4, ...lines.map(l => l.length));
    const w = maxLen * size * 0.62;
    const h = lines.length * size * 1.4;
    return { x: item.x - w, y: item.y, width: w, height: h };
  }
  if (item.type === 'image' || item.type === 'plot') {
    return { x: item.x, y: item.y, width: item.width, height: item.height };
  }
  return null;
}

export function renderPage(ctx, width, height, page, view, options = {}) {
  const { selectedId = null, previewItem = null, onAssetLoad = null } = options;
  const dpr = window.devicePixelRatio || 1;
  drawBackground(ctx, width, height, page.background || 'dark', view);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.scale(dpr, dpr);
  ctx.translate(view.x, view.y);
  ctx.scale(view.scale, view.scale);

  // Optional PDF/page background image
  if (page.bgImage) {
    drawImageItem(ctx, page.bgImage, onAssetLoad);
  }

  const items = page.items || [];
  for (const item of items) {
    drawItem(ctx, item, onAssetLoad);
  }
  if (previewItem) {
    drawItem(ctx, previewItem, onAssetLoad);
  }

  if (selectedId) {
    const sel = items.find(it => it.id === selectedId);
    const b = getItemBounds(sel);
    if (b) {
      ctx.save();
      ctx.strokeStyle = '#f5c84c';
      ctx.lineWidth = 1.8 / view.scale;
      ctx.setLineDash([6 / view.scale, 4 / view.scale]);
      ctx.strokeRect(b.x - 4, b.y - 4, b.width + 8, b.height + 8);
      ctx.setLineDash([]);
      // Resize handle (bottom-left for RTL / bottom-right)
      if (sel.type === 'image' || sel.type === 'plot') {
        const hs = 10 / view.scale;
        ctx.fillStyle = '#f5c84c';
        ctx.fillRect(b.x + b.width - hs / 2, b.y + b.height - hs / 2, hs, hs);
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawItem(ctx, item, onAssetLoad) {
  if (item.type === 'stroke') drawStroke(ctx, item);
  else if (item.type === 'shape') drawShape(ctx, item);
  else if (item.type === 'plot') drawFunctionPlot(ctx, item);
  else if (item.type === 'text') drawText(ctx, item);
  else if (item.type === 'image') drawImageItem(ctx, item, onAssetLoad);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
