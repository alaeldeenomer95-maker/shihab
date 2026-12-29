// Smart Pen shape recognition: snaps rough freehand strokes into
// clean line, circle, rectangle, or triangle; returns null if it looks like handwriting.

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointToSegDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdpSimplify(pts, eps) {
  if (pts.length <= 2) return pts.slice();
  let maxD = 0, idx = 0;
  const first = pts[0], last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointToSegDist(pts[i], first, last);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const left = rdpSimplify(pts.slice(0, idx + 1), eps);
    const right = rdpSimplify(pts.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

export function recognizeSmartShape(points, style) {
  if (!points || points.length < 6) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let pathLen = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) pathLen += dist(points[i - 1], p);
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 28 || pathLen < 30) return null;

  const start = points[0];
  const end = points[points.length - 1];
  const endDist = dist(start, end);

  // 1. Straight line check
  const straightRatio = endDist / pathLen;
  if (straightRatio > 0.88) {
    let maxDev = 0;
    for (const p of points) {
      const d = pointToSegDist(p, start, end);
      if (d > maxDev) maxDev = d;
    }
    if (maxDev < Math.max(12, endDist * 0.085)) {
      return {
        type: 'shape',
        shape: 'line',
        x1: start.x, y1: start.y,
        x2: end.x, y2: end.y,
        color: style.color,
        width: style.width,
        opacity: style.opacity ?? 1
      };
    }
  }

  // Only recognize closed shapes if start & end are reasonably close
  const isClosed = endDist < Math.max(36, diag * 0.32);
  if (!isClosed) return null;

  // 2. Circle check
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const radii = points.map(p => Math.hypot(p.x - cx, p.y - cy));
  const avgR = radii.reduce((a, b) => a + b, 0) / radii.length;
  const aspect = Math.min(w, h) / Math.max(w, h);
  if (avgR > 14 && aspect > 0.72) {
    const variance = radii.reduce((a, r) => a + Math.abs(r - avgR), 0) / radii.length;
    if (variance / avgR < 0.16) {
      return {
        type: 'shape',
        shape: 'circle',
        x1: cx - avgR, y1: cy - avgR,
        x2: cx + avgR, y2: cy + avgR,
        color: style.color,
        width: style.width,
        opacity: style.opacity ?? 1
      };
    }
  }

  // 3. Polygon simplification for triangle & rectangle
  const closedPts = points.concat([points[0]]);
  const simplified = rdpSimplify(closedPts, Math.max(10, diag * 0.075));
  // Remove closing duplicate if close to first
  let verts = simplified.slice();
  if (verts.length > 2 && dist(verts[0], verts[verts.length - 1]) < Math.max(24, diag * 0.18)) {
    verts.pop();
  }
  // Merge very close adjacent vertices
  const merged = [];
  for (const v of verts) {
    if (!merged.length || dist(merged[merged.length - 1], v) > diag * 0.12) {
      merged.push(v);
    }
  }
  if (merged.length > 2 && dist(merged[0], merged[merged.length - 1]) < diag * 0.12) {
    merged.pop();
  }

  if (merged.length === 3) {
    return {
      type: 'shape',
      shape: 'custom_poly',
      points: merged.map(p => ({ x: p.x, y: p.y })),
      color: style.color,
      width: style.width,
      opacity: style.opacity ?? 1
    };
  }

  if (merged.length === 4) {
    // Check if roughly axis-aligned rectangle
    const rectArea = w * h;
    let polyArea = 0;
    for (let i = 0; i < 4; i++) {
      const a = merged[i], b = merged[(i + 1) % 4];
      polyArea += (a.x * b.y - b.x * a.y);
    }
    polyArea = Math.abs(polyArea) / 2;
    if (polyArea / rectArea > 0.72) {
      return {
        type: 'shape',
        shape: 'rect',
        x1: minX, y1: minY,
        x2: maxX, y2: maxY,
        color: style.color,
        width: style.width,
        opacity: style.opacity ?? 1
      };
    }
    return {
      type: 'shape',
      shape: 'custom_poly',
      points: merged.map(p => ({ x: p.x, y: p.y })),
      color: style.color,
      width: style.width,
      opacity: style.opacity ?? 1
    };
  }

  return null;
}
