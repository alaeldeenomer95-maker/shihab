// Interactive draggable & rotatable math instruments:
// - Ruler (مسطرة): drag, rotate, and snaps pen strokes cleanly along its top edge.
// - Protractor (منقلة): drag, rotate, 0-180 degree translucent semicircular guide.
// - Compass (فرجار): drag pivot, adjust radius, drag pencil handle to draw arcs/circles.

export class MathInstruments {
  constructor(layerEl, { screenToWorld, worldToScreen, onAddArc, getStyle }) {
    this.layer = layerEl;
    this.screenToWorld = screenToWorld;
    this.worldToScreen = worldToScreen;
    this.onAddArc = onAddArc;
    this.getStyle = getStyle;

    this.state = {
      ruler:      { visible: false, x: 180, y: 220, angle: 0, length: 420, height: 64 },
      protractor: { visible: false, x: 320, y: 300, angle: 0, radius: 135 },
      compass:    { visible: false, cx: 360, cy: 280, radius: 110, angle: 0, drawing: false, startAngle: 0 }
    };

    this.els = {};
    this._buildRuler();
    this._buildProtractor();
    this._buildCompass();
  }

  toggle(name) {
    if (!this.state[name]) return false;
    const st = this.state[name];
    st.visible = !st.visible;
    if (st.visible) {
      // Center in viewport when shown
      const rect = this.layer.getBoundingClientRect();
      if (name === 'ruler') {
        st.x = Math.max(40, rect.width / 2 - st.length / 2);
        st.y = Math.max(90, rect.height / 2 - 32);
      } else if (name === 'protractor') {
        st.x = rect.width / 2;
        st.y = rect.height / 2 + 40;
      } else if (name === 'compass') {
        st.cx = rect.width / 2;
        st.cy = rect.height / 2;
      }
    }
    this.render();
    return st.visible;
  }

  isVisible(name) {
    return !!this.state[name]?.visible;
  }

  // If ruler is visible and screen point (sx, sy) is within 24px of ruler's top edge,
  // project the point directly onto the ruler's straight edge!
  snapScreenPointToRuler(sx, sy) {
    const r = this.state.ruler;
    if (!r.visible) return null;
    const rad = (r.angle * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    // Ruler origin is center (cx, cy)
    const cx = r.x + r.length / 2;
    const cy = r.y + r.height / 2;
    // Transform point into ruler local coords
    const dx = sx - cx, dy = sy - cy;
    const lx = dx * cos + dy * sin;
    const ly = -dx * sin + dy * cos;
    const halfL = r.length / 2 + 12;
    const topEdgeY = -r.height / 2;
    if (lx >= -halfL && lx <= halfL && Math.abs(ly - topEdgeY) <= 26) {
      const projLy = topEdgeY - 1;
      return {
        x: cx + lx * cos - projLy * sin,
        y: cy + lx * sin + projLy * cos
      };
    }
    return null;
  }

  _buildRuler() {
    const el = document.createElement('div');
    el.className = 'inst inst-ruler hidden';
    const r = this.state.ruler;
    // Build cm/mm tick marks SVG
    let ticks = '';
    const pxPerCm = 38;
    const maxCm = Math.floor((r.length - 20) / pxPerCm);
    for (let i = 0; i <= maxCm * 5; i++) {
      const x = 14 + (i * pxPerCm) / 5;
      const isCm = i % 5 === 0;
      const h = isCm ? 18 : 9;
      ticks += `<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="#f5c84c" stroke-width="${isCm ? 1.5 : 1}" opacity="${isCm ? 0.95 : 0.6}"/>`;
      if (isCm) {
        ticks += `<text x="${x}" y="30" fill="#f4f5ff" font-size="10" text-anchor="middle" font-family="Tajawal,sans-serif">${i / 5}</text>`;
      }
    }
    el.innerHTML = `
      <svg width="${r.length}" height="${r.height}" viewBox="0 0 ${r.length} ${r.height}">
        <rect x="0.5" y="0.5" width="${r.length - 1}" height="${r.height - 1}" rx="8" fill="rgba(27,31,75,0.78)" stroke="rgba(245,200,76,0.75)" stroke-width="1.5"/>
        ${ticks}
      </svg>
      <div class="inst-meta"><span class="inst-angle">0°</span></div>
      <button type="button" class="inst-handle inst-rotate" title="تدوير المسطرة">↻</button>
      <button type="button" class="inst-handle inst-close" title="إخفاء">✕</button>
    `;
    this.layer.appendChild(el);
    this.els.ruler = el;

    el.querySelector('.inst-close').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      r.visible = false;
      this.render();
    });

    this._makeDraggable(el, (dx, dy) => {
      r.x += dx; r.y += dy; this.render();
    });

    const rotBtn = el.querySelector('.inst-rotate');
    this._makeRotatable(rotBtn, () => ({ x: r.x + r.length / 2, y: r.y + r.height / 2 }), (deg) => {
      r.angle = deg; this.render();
    });
  }

  _buildProtractor() {
    const el = document.createElement('div');
    el.className = 'inst inst-protractor hidden';
    const p = this.state.protractor;
    const R = p.radius;
    const w = R * 2 + 20, h = R + 24;
    const cx = w / 2, cy = h - 14;
    let ticks = '';
    for (let deg = 0; deg <= 180; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const isMajor = deg % 30 === 0;
      const isMid = deg % 10 === 0;
      const r1 = R - (isMajor ? 18 : isMid ? 12 : 7);
      const x1 = cx - Math.cos(rad) * r1, y1 = cy - Math.sin(rad) * r1;
      const x2 = cx - Math.cos(rad) * R,  y2 = cy - Math.sin(rad) * R;
      ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#f5c84c" stroke-width="${isMajor ? 1.5 : 0.9}" opacity="${isMajor ? 0.95 : 0.65}"/>`;
      if (isMajor) {
        const tx = cx - Math.cos(rad) * (R - 29);
        const ty = cy - Math.sin(rad) * (R - 29) + 3;
        ticks += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#f4f5ff" font-size="10" text-anchor="middle" font-family="Tajawal,sans-serif">${deg}°</text>`;
      }
    }
    el.innerHTML = `
      <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <path d="M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy} Z" fill="rgba(27,31,75,0.72)" stroke="rgba(245,200,76,0.8)" stroke-width="1.6"/>
        <circle cx="${cx}" cy="${cy}" r="4" fill="#f5c84c"/>
        <line x1="${cx - R}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="rgba(245,200,76,0.5)" stroke-width="1"/>
        <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - R}" stroke="rgba(245,200,76,0.35)" stroke-dasharray="4 3"/>
        ${ticks}
      </svg>
      <div class="inst-meta"><span class="inst-angle">0°</span></div>
      <button type="button" class="inst-handle inst-rotate" title="تدوير المنقلة">↻</button>
      <button type="button" class="inst-handle inst-close" title="إخفاء">✕</button>
    `;
    this.layer.appendChild(el);
    this.els.protractor = el;

    el.querySelector('.inst-close').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      p.visible = false;
      this.render();
    });

    this._makeDraggable(el, (dx, dy) => {
      p.x += dx; p.y += dy; this.render();
    });

    this._makeRotatable(el.querySelector('.inst-rotate'), () => ({ x: p.x, y: p.y }), (deg) => {
      p.angle = deg; this.render();
    });
  }

  _buildCompass() {
    const el = document.createElement('div');
    el.className = 'inst inst-compass hidden';
    el.innerHTML = `
      <div class="compass-pivot" title="اسحب لتحريك مركز الفرجار">⊕</div>
      <div class="compass-arm"></div>
      <div class="compass-tip" title="اسحب للرسم (أو غيّر نصف القطر بالزر ±)">✎</div>
      <div class="compass-controls">
        <button type="button" class="c-minus" title="تقليل نصف القطر">−</button>
        <span class="c-radius">110px</span>
        <button type="button" class="c-plus" title="زيادة نصف القطر">+</button>
        <button type="button" class="c-circle" title="ارسم دائرة كاملة">○</button>
        <button type="button" class="c-close" title="إخفاء">✕</button>
      </div>
    `;
    this.layer.appendChild(el);
    this.els.compass = el;
    const c = this.state.compass;

    el.querySelector('.c-close').addEventListener('pointerdown', (e) => { e.stopPropagation(); c.visible = false; this.render(); });
    el.querySelector('.c-minus').addEventListener('pointerdown', (e) => { e.stopPropagation(); c.radius = Math.max(30, c.radius - 15); this.render(); });
    el.querySelector('.c-plus').addEventListener('pointerdown', (e) => { e.stopPropagation(); c.radius = Math.min(340, c.radius + 15); this.render(); });
    el.querySelector('.c-circle').addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const centerW = this.screenToWorld(c.cx, c.cy);
      const edgeW = this.screenToWorld(c.cx + c.radius, c.cy);
      const rW = Math.hypot(edgeW.x - centerW.x, edgeW.y - centerW.y);
      const st = this.getStyle();
      this.onAddArc({
        type: 'shape', shape: 'arc',
        cx: centerW.x, cy: centerW.y, r: rW,
        startAngle: 0, endAngle: Math.PI * 2, ccw: false,
        color: st.color, width: st.width, opacity: 1
      });
    });

    // Drag pivot
    this._makeDraggable(el.querySelector('.compass-pivot'), (dx, dy) => {
      c.cx += dx; c.cy += dy; this.render();
    });

    // Drag pencil tip to draw an arc!
    const tip = el.querySelector('.compass-tip');
    tip.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      try { tip.setPointerCapture(e.pointerId); } catch {}
      const startAngle = Math.atan2(e.clientY - c.cy, e.clientX - c.cx);
      let prevAngle = startAngle;
      let totalSweep = 0;

      const onMove = (ev) => {
        const curAngle = Math.atan2(ev.clientY - c.cy, ev.clientX - c.cx);
        let delta = curAngle - prevAngle;
        if (delta > Math.PI) delta -= Math.PI * 2;
        if (delta < -Math.PI) delta += Math.PI * 2;
        totalSweep += delta;
        prevAngle = curAngle;
        c.angle = (curAngle * 180) / Math.PI;
        this.render();
      };
      const onUp = () => {
        tip.removeEventListener('pointermove', onMove);
        tip.removeEventListener('pointerup', onUp);
        if (Math.abs(totalSweep) > 0.05) {
          const centerW = this.screenToWorld(c.cx, c.cy);
          const edgeW = this.screenToWorld(c.cx + c.radius, c.cy);
          const rW = Math.hypot(edgeW.x - centerW.x, edgeW.y - centerW.y);
          const st = this.getStyle();
          const endAngle = Math.abs(totalSweep) >= Math.PI * 1.92 ? startAngle + Math.PI * 2 : startAngle + totalSweep;
          this.onAddArc({
            type: 'shape', shape: 'arc',
            cx: centerW.x, cy: centerW.y, r: rW,
            startAngle, endAngle, ccw: totalSweep < 0,
            color: st.color, width: st.width, opacity: 1
          });
        }
      };
      tip.addEventListener('pointermove', onMove);
      tip.addEventListener('pointerup', onUp);
    });
  }

  _makeDraggable(handleEl, onDelta) {
    handleEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.stopPropagation();
      try { handleEl.setPointerCapture(e.pointerId); } catch {}
      let lx = e.clientX, ly = e.clientY;
      const onMove = (ev) => {
        onDelta(ev.clientX - lx, ev.clientY - ly);
        lx = ev.clientX; ly = ev.clientY;
      };
      const onUp = () => {
        handleEl.removeEventListener('pointermove', onMove);
        handleEl.removeEventListener('pointerup', onUp);
      };
      handleEl.addEventListener('pointermove', onMove);
      handleEl.addEventListener('pointerup', onUp);
    });
  }

  _makeRotatable(btnEl, getCenter, onAngle) {
    btnEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      try { btnEl.setPointerCapture(e.pointerId); } catch {}
      const center = getCenter();
      const startPointerAngle = Math.atan2(e.clientY - center.y, e.clientX - center.x);
      const el = btnEl.closest('.inst');
      const startDeg = parseFloat(el.dataset.angle || '0');
      const onMove = (ev) => {
        const cur = Math.atan2(ev.clientY - center.y, ev.clientX - center.x);
        let deg = Math.round(startDeg + ((cur - startPointerAngle) * 180) / Math.PI);
        // Gentle magnetic snap to 0, 30, 45, 60, 90, 180
        for (const snap of [0, 30, 45, 60, 90, 120, 135, 150, 180, -30, -45, -60, -90]) {
          if (Math.abs(deg - snap) <= 3) { deg = snap; break; }
        }
        onAngle(deg);
      };
      const onUp = () => {
        btnEl.removeEventListener('pointermove', onMove);
        btnEl.removeEventListener('pointerup', onUp);
      };
      btnEl.addEventListener('pointermove', onMove);
      btnEl.addEventListener('pointerup', onUp);
    });
  }

  render() {
    // Ruler
    const r = this.state.ruler, rEl = this.els.ruler;
    rEl.classList.toggle('hidden', !r.visible);
    if (r.visible) {
      rEl.style.left = r.x + 'px';
      rEl.style.top = r.y + 'px';
      rEl.style.width = r.length + 'px';
      rEl.style.height = r.height + 'px';
      rEl.style.transform = `rotate(${r.angle}deg)`;
      rEl.dataset.angle = String(r.angle);
      rEl.querySelector('.inst-angle').textContent = `${r.angle}°`;
    }

    // Protractor
    const p = this.state.protractor, pEl = this.els.protractor;
    pEl.classList.toggle('hidden', !p.visible);
    if (p.visible) {
      const w = p.radius * 2 + 20, h = p.radius + 24;
      pEl.style.left = (p.x - w / 2) + 'px';
      pEl.style.top = (p.y - (h - 14)) + 'px';
      pEl.style.transformOrigin = `${w / 2}px ${h - 14}px`;
      pEl.style.transform = `rotate(${p.angle}deg)`;
      pEl.dataset.angle = String(p.angle);
      pEl.querySelector('.inst-angle').textContent = `${p.angle}°`;
    }

    // Compass
    const c = this.state.compass, cEl = this.els.compass;
    cEl.classList.toggle('hidden', !c.visible);
    if (c.visible) {
      cEl.style.left = c.cx + 'px';
      cEl.style.top = c.cy + 'px';
      const rad = (c.angle * Math.PI) / 180;
      const tipX = Math.cos(rad) * c.radius;
      const tipY = Math.sin(rad) * c.radius;
      const arm = cEl.querySelector('.compass-arm');
      arm.style.width = c.radius + 'px';
      arm.style.transform = `rotate(${c.angle}deg)`;
      const tip = cEl.querySelector('.compass-tip');
      tip.style.transform = `translate(${tipX}px, ${tipY}px)`;
      cEl.querySelector('.c-radius').textContent = `${Math.round(c.radius)}px`;
    }
  }
}
