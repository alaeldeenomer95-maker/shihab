// Local lesson storage (IndexedDB) + PNG/PDF export (jsPDF) + PDF import (pdf.js)
import { renderPage } from './renderer.js';

const DB_NAME = 'shihab_whiteboard_db';
const DB_VER = 1;
const STORE = 'lessons';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLesson(lesson) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const record = { ...lesson, updatedAt: Date.now() };
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listLessons() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const rows = (req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function loadLesson(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteLesson(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function exportCurrentPagePNG(canvas, title) {
  const link = document.createElement('a');
  const safeName = (title || 'سبورة-شهاب').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  link.download = `${safeName}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export async function exportLessonPDF(pages, view, title) {
  const jspdfLib = window.jspdf;
  if (!jspdfLib || !jspdfLib.jsPDF) {
    throw new Error('مكتبة تصدير PDF غير محمّلة. تأكد من الاتصال بالإنترنت ثم حاول مجدداً.');
  }
  const { jsPDF } = jspdfLib;
  const W = 1280, H = 720;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [W, H] });
  const off = document.createElement('canvas');
  off.width = W;
  off.height = H;
  const ctx = off.getContext('2d');
  // Render at dpr=1 on offscreen canvas
  const origDpr = window.devicePixelRatio;
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
  try {
    for (let i = 0; i < pages.length; i++) {
      if (i > 0) pdf.addPage([W, H], 'landscape');
      renderPage(ctx, W, H, pages[i], { x: W / 2, y: H / 2, scale: 1 });
      const dataUrl = off.toDataURL('image/jpeg', 0.92);
      pdf.addImage(dataUrl, 'JPEG', 0, 0, W, H);
    }
  } finally {
    Object.defineProperty(window, 'devicePixelRatio', { value: origDpr, configurable: true });
  }
  const safeName = (title || 'درس-شهاب').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  pdf.save(`${safeName}.pdf`);
}

export async function importPdfFileAsPages(file, maxPages = 20) {
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) {
    throw new Error('مكتبة قراءة PDF غير محمّلة. تأكد من الاتصال بالإنترنت.');
  }
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  }
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const count = Math.min(doc.numPages, maxPages);
  const importedPages = [];

  for (let p = 1; p <= count; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width;
    canvas.height = vp.height;
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    // Fit nicely around world origin (0, 0)
    const targetW = Math.min(900, vp.width);
    const targetH = (vp.height / vp.width) * targetW;
    importedPages.push({
      id: 'p_' + Date.now() + '_' + p,
      background: 'white',
      bgImage: {
        type: 'image',
        src: dataUrl,
        x: -targetW / 2,
        y: -targetH / 2,
        width: targetW,
        height: targetH
      },
      items: []
    });
  }
  return importedPages;
}
