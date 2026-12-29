// Safely extracts exam questions from the site's 3 exam HTML files (no eval!)
// and renders any selected question onto a crisp high-DPI card image for the whiteboard.

export const EXAM_SOURCES = [
  { id: 'bab1', title: 'الباب الأول: مبدأ العد والمضاريب والتباديل والتوافيق', url: 'exams/bab1-combinatorics.html' },
  { id: 'bab2', title: 'الباب الثاني: الدوال والنهايات', url: 'exams/bab2-functions-limits.html' },
  { id: 'bab3', title: 'الباب الثالث: التفاضل', url: 'exams/bab3-calculus.html' }
];

const cache = new Map();

function cleanMathHtml(raw) {
  if (!raw) return '';
  let s = raw
    // Resolve template interpolations from exam helper functions
    .replace(/\$\{\s*cp\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)\s*\}/g, '($1 $2 $3)')
    .replace(/\$\{\s*lim\(\s*["']([^"']+)["']\s*\)\s*\}/g, 'نها(س ← $1) ')
    .replace(/\$\{\s*frac\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)\s*\}/g, '($1) / ($2)');

  // Convert HTML math spans to clean readable text
  const doc = new DOMParser().parseFromString('<div>' + s + '</div>', 'text/html');
  const root = doc.body.firstChild;

  // Replace .frac with (num)/(den)
  root.querySelectorAll('.frac').forEach(el => {
    const num = el.querySelector('.num')?.textContent?.trim() || '';
    const den = el.querySelector('.den')?.textContent?.trim() || '';
    el.replaceWith(`(${num} / ${den})`);
  });
  // Replace .fact with n!
  root.querySelectorAll('.fact').forEach(el => {
    el.replaceWith(el.textContent.trim() + '!');
  });
  // Replace sup with ^
  root.querySelectorAll('sup').forEach(el => {
    const map = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','٠':'⁰','١':'¹','٢':'²','٣':'³','٤':'⁴','٥':'⁵','٦':'⁶','٧':'⁷','٨':'⁸','٩':'⁹' };
    const t = el.textContent.trim();
    const superText = [...t].map(c => map[c] || c).join('');
    el.replaceWith(superText === t ? '^' + t : superText);
  });
  // Replace .comb-perm
  root.querySelectorAll('.comb-perm').forEach(el => {
    const sup = el.querySelector('.sup')?.textContent?.trim() || '';
    const letT = el.querySelector('.letter')?.textContent?.trim() || '';
    const sub = el.querySelector('.sub')?.textContent?.trim() || '';
    el.replaceWith(`${sup}${letT}${sub}`);
  });

  return root.textContent.replace(/\s+/g, ' ').trim();
}

function parseQuestionsArrayFromHtml(html) {
  const startMatch = html.match(/const\s+questions\s*=\s*\[/);
  if (!startMatch) return [];
  const startIdx = startMatch.index + startMatch[0].length;
  // Find matching closing ];
  let depth = 1, i = startIdx, inStr = null, esc = false;
  while (i < html.length && depth > 0) {
    const ch = html[i];
    if (esc) { esc = false; i++; continue; }
    if (inStr) {
      if (ch === '\\') esc = true;
      else if (ch === inStr) inStr = null;
    } else {
      if (ch === '"' || ch === "'" || ch === '`') inStr = ch;
      else if (ch === '[') depth++;
      else if (ch === ']') depth--;
    }
    i++;
  }
  const block = html.slice(startIdx, i - 1);

  // Extract each top-level { ... } object
  const objects = [];
  let objDepth = 0, objStart = -1;
  inStr = null; esc = false;
  for (let k = 0; k < block.length; k++) {
    const ch = block[k];
    if (esc) { esc = false; continue; }
    if (inStr) {
      if (ch === '\\') esc = true;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') {
      if (objDepth === 0) objStart = k;
      objDepth++;
    } else if (ch === '}') {
      objDepth--;
      if (objDepth === 0 && objStart >= 0) {
        objects.push(block.slice(objStart, k + 1));
        objStart = -1;
      }
    }
  }

  function extractStringProp(objText, key) {
    const re = new RegExp(key + '\\s*:\\s*([`"\'])');
    const m = objText.match(re);
    if (!m) return '';
    const q = m[1];
    let idx = m.index + m[0].length;
    let out = '', e = false;
    while (idx < objText.length) {
      const c = objText[idx++];
      if (e) { out += c; e = false; continue; }
      if (c === '\\') { e = true; continue; }
      if (c === q) break;
      out += c;
    }
    return out;
  }

  function extractOptions(objText) {
    const m = objText.match(/options\s*:\s*\[/);
    if (!m) return [];
    let idx = m.index + m[0].length;
    const opts = [];
    while (idx < objText.length) {
      while (idx < objText.length && /[\s,]/.test(objText[idx])) idx++;
      if (objText[idx] === ']') break;
      const q = objText[idx];
      if (q !== '"' && q !== "'" && q !== '`') { idx++; continue; }
      idx++;
      let val = '', e = false;
      while (idx < objText.length) {
        const c = objText[idx++];
        if (e) { val += c; e = false; continue; }
        if (c === '\\') { e = true; continue; }
        if (c === q) break;
        val += c;
      }
      opts.push(cleanMathHtml(val));
    }
    return opts;
  }

  return objects.map((objText, idx) => {
    const section = cleanMathHtml(extractStringProp(objText, 'section'));
    const q = cleanMathHtml(extractStringProp(objText, 'q'));
    const options = extractOptions(objText);
    const ansM = objText.match(/answer\s*:\s*(\d+)/);
    return {
      index: idx + 1,
      section,
      q,
      options,
      answer: ansM ? Number(ansM[1]) : 0
    };
  }).filter(item => item.q);
}

export async function loadExamQuestions(examId) {
  if (cache.has(examId)) return cache.get(examId);
  const src = EXAM_SOURCES.find(e => e.id === examId);
  if (!src) return [];
  const res = await fetch(src.url);
  if (!res.ok) throw new Error('تعذر تحميل ملف الاختبار');
  const html = await res.text();
  const list = parseQuestionsArrayFromHtml(html);
  cache.set(examId, list);
  return list;
}

// Render a question card to a crisp high-DPI PNG data URL so it becomes a movable board object
export function renderQuestionCardToDataUrl(examTitle, question) {
  const scale = 2;
  const cardW = 540;
  const pad = 22;
  const tmpCanvas = document.createElement('canvas');
  const ctx = tmpCanvas.getContext('2d');

  // Word-wrap helper for RTL Arabic
  function wrapLines(text, maxW, font) {
    ctx.font = font;
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  const qFont = '700 19px Cairo, Tajawal, sans-serif';
  const optFont = '600 16px Tajawal, sans-serif';
  const qLines = wrapLines(question.q, cardW - pad * 2, qFont);
  const optLetters = ['أ', 'ب', 'ج', 'د'];
  const optRows = (question.options || []).map((opt, i) => `(${optLetters[i] || i + 1})  ${opt}`);

  const headerH = 38;
  const qBlockH = qLines.length * 30 + 14;
  const optsBlockH = Math.ceil(optRows.length / 2) * 38 + 12;
  const cardH = pad + headerH + qBlockH + optsBlockH + pad;

  tmpCanvas.width = cardW * scale;
  tmpCanvas.height = cardH * scale;
  ctx.scale(scale, scale);

  // Card background (night purple with gold border)
  ctx.fillStyle = 'rgba(21, 25, 66, 0.96)';
  ctx.strokeStyle = '#f5c84c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(1, 1, cardW - 2, cardH - 2, 16);
  ctx.fill();
  ctx.stroke();

  // Header badge
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f5c84c';
  ctx.font = '800 13px Cairo, Tajawal, sans-serif';
  const badgeText = `سؤال ${question.index} · ${question.section || examTitle}`;
  ctx.fillText(badgeText, cardW - pad, pad);

  // Divider
  ctx.strokeStyle = 'rgba(245, 200, 76, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, pad + 26);
  ctx.lineTo(cardW - pad, pad + 26);
  ctx.stroke();

  // Question text
  ctx.fillStyle = '#ffffff';
  ctx.font = qFont;
  let y = pad + headerH;
  for (const line of qLines) {
    ctx.fillText(line, cardW - pad, y);
    y += 30;
  }
  y += 10;

  // Options in 2 columns
  ctx.font = optFont;
  const colW = (cardW - pad * 2 - 12) / 2;
  optRows.forEach((txt, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const ox = col === 0 ? cardW - pad - colW : pad;
    const oy = y + row * 38;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.strokeStyle = 'rgba(227, 230, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(ox, oy, colW, 31, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e3e6ff';
    ctx.fillText(txt, ox + colW - 10, oy + 7);
  });

  return { dataUrl: tmpCanvas.toDataURL('image/png'), width: cardW, height: cardH };
}
