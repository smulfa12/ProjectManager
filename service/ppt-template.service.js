/**
 * PPT Template — simpan template .pptx di browser ini (IndexedDB, tidak diunggah ke server)
 * dan muat library JSZip dari CDN saat dibutuhkan.
 */
const SRC = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
// SRI: browser menolak file bila isinya berbeda dari versi resmi (CDN disusupi)
const SRI = 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG';
let loading = null;
export function loadZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!loading)
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SRC;
      s.integrity = SRI;
      s.crossOrigin = 'anonymous';
      s.onload = () => resolve(window.JSZip);
      s.onerror = () => {
        loading = null;
        reject(new Error('Gagal memuat modul PPT — periksa koneksi internet'));
      };
      document.head.appendChild(s);
    });
  return loading;
}

/* ---------- Simpan template di browser (IndexedDB) ---------- */

const DB = 'pm-ppt';
const idb = () =>
  new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', mode);
    const req = fn(tx.objectStore('files'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
let memo = null; // cadangan bila IndexedDB tidak tersedia
export async function saveTemplate(file) {
  const rec = { name: file.name, size: file.size, savedAt: new Date().toISOString(), data: await file.arrayBuffer() };
  memo = rec;
  try {
    await idbDo('readwrite', (s) => s.put(rec, 'template'));
  } catch { /* tetap pakai memo */ }
  return rec;
}
export async function getTemplate() {
  try {
    return (await idbDo('readonly', (s) => s.get('template'))) || memo;
  } catch {
    return memo;
  }
}
export async function removeTemplate() {
  memo = null;
  try {
    await idbDo('readwrite', (s) => s.delete('template'));
  } catch { /* abaikan */ }
}
