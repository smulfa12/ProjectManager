/**
 * PPT Service — isi template PowerPoint (.pptx) kantor dengan data laporan, langsung di browser.
 *
 * Template cukup diberi PENANDA teks:
 *   {{client}}, {{periode}}, {{total_tiket}} …            → diganti nilai tunggal
 *   {{project.jira}} {{project.nama}} … di satu baris tabel → baris diulang per data
 *   {{live.jira}} … di paragraf biasa (bukan tabel)         → paragraf (bullet) diulang per data
 * Tabel yang barisnya melebihi "maks baris per slide" otomatis lanjut ke slide berikutnya
 * (slide digandakan dengan desain yang sama).
 *   {{per_client}} di sebuah slide (Semua client + breakdown aktif)  → slide diulang per client,
 *                                                                     isinya data client itu saja
 *   Gambar dengan Alt Text "{{logo}}"  → diganti logo client (slide per client / filter 1 client);
 *                                        tanpa logo → gambar dihapus
 *   {{status=Development,SIT}} di sebuah slide → list project/prl/update di slide itu hanya
 *                                                tiket dengan status tsb (lihat matchStatuses)
 *
 * Library JSZip dimuat dari CDN saat dibutuhkan. Template disimpan di browser ini (IndexedDB),
 * tidak diunggah ke server.
 */
import * as report from './report.service.js';
import * as projects from './project.service.js';
import * as clients from './client.service.js';
import * as master from './master.service.js';
import * as sla from './sla.service.js';
import { submitOf } from './activity-report.service.js';
import * as attention from './attention.service.js';
import { today, dateLabel, dateTimeLabel, inRange, rupiah, number } from './format.service.js';

const SRC = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
let loading = null;
function loadZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!loading)
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SRC;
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

/* ---------- Daftar penanda ---------- */

export const SCALARS = {
  client: 'Nama client (atau "Semua client")',
  periode: 'Periode, mis. 1 Jan 2026 s/d 31 Des 2026',
  dari: 'Tanggal awal periode',
  sampai: 'Tanggal akhir periode',
  tanggal: 'Tanggal hari ini',
  total_tiket: 'Jumlah tiket (project/CR + PRL) dalam periode',
  total_cr: 'Jumlah project/CR',
  total_prl: 'Jumlah PRL',
  belum_selesai: 'Tiket belum selesai (aktif) s/d akhir periode — termasuk yang mulai sebelum periode',
  belum_selesai_cr: 'Project/CR belum selesai (aktif)',
  belum_selesai_prl: 'PRL belum selesai (aktif)',
  selesai: 'Tiket selesai',
  prl_lewat_sla: 'PRL lewat SLA permanen',
  jumlah_live: 'Jumlah Jira Live / Closed dalam periode',
  jumlah_update: 'Jumlah update (History) dalam periode',
  jumlah_client: 'Jumlah client yang punya tiket dalam periode',
  jumlah_attention: 'Jumlah catatan Need Attention yang belum selesai',
  logo: 'BUKAN teks: sisipkan gambar apa saja, lalu Alt Text gambar = {{logo}} → diganti logo client',
  status_filter: 'Status yang dipakai filter {{status=…}} di slide itu',
  jumlah_project: 'Jumlah project/CR di slide itu (mengikuti filter status)',
  jumlah_prl: 'Jumlah PRL di slide itu (mengikuti filter status)',
  per_client: 'Tanda slide breakdown: slide diulang untuk tiap client (teks ini hilang di hasil)',
  mandays: 'Total mandays project/CR',
  revenue: 'Total revenue (Rp)',
  gross_profit: 'Total gross profit (Rp)',
};

export const LISTS = {
  project: { label: 'Project / CR', fields: ['no', 'jira', 'nama', 'client', 'tipe', 'modul', 'pic_bank', 'pic_mlpt', 'status', 'start', 'target', 'submit', 'selesai', 'mandays', 'revenue', 'update', 'tgl_update', 'tgl_live', 'remark'] },
  prl: { label: 'PRL', fields: ['no', 'jira', 'nama', 'client', 'modul', 'prioritas', 'pic_bank', 'pic_mlpt', 'lapor', 'submit', 'batas_sementara', 'sla_sementara', 'batas_permanen', 'sla_permanen', 'status', 'update', 'tgl_update', 'tgl_live', 'remark'] },
  live: { label: 'Jira Live / Closed', fields: ['no', 'jira', 'nama', 'client', 'tipe', 'pic_mlpt', 'status_awal', 'status_akhir', 'alur', 'tanggal'] },
  update: { label: 'History update dalam periode', fields: ['no', 'tanggal', 'jira', 'nama', 'client', 'status', 'isi', 'oleh'] },
  client: { label: 'Ringkasan per client (Semua client)', fields: ['no', 'nama', 'kode', 'total_tiket', 'total_cr', 'total_prl', 'belum_selesai', 'belum_selesai_cr', 'belum_selesai_prl', 'selesai', 'prl_lewat_sla', 'jumlah_live', 'jumlah_attention', 'mandays', 'revenue', 'gross_profit'] },
  attention: { label: 'Need Attention (belum selesai + selesai dalam periode)', fields: ['no', 'client', 'judul', 'detail', 'tindak_lanjut', 'prioritas', 'status', 'pic', 'target', 'jira', 'dibuat', 'oleh', 'selesai'] },
  status: { label: 'Jumlah tiket per status', fields: ['nama', 'jumlah'] },
  sla: { label: 'SLA PRL per prioritas', fields: ['prioritas', 'jumlah', 'tercapai', 'terlambat', 'lewat', 'berjalan', 'persen'] },
};

/* ---------- Data laporan ---------- */

const lastUpdate = (p) => projects.history(p.id).find((h) => h.action !== 'create' && h.note);
const dl = (v) => (v ? dateLabel(String(v).slice(0, 10)) : '');
/** Urutan list di PPT: No Jira terbesar → terkecil (angka di No Jira; tanpa angka di akhir). */
const jiraNum = (j) => {
  const m = String(j || '').match(/(\d+)\D*$/);
  return m ? Number(m[1]) : -1;
};
const byJiraDesc = (a, b) => jiraNum(b.jira) - jiraNum(a.jira) || String(a.jira || '').localeCompare(String(b.jira || ''));
const sortJira = (list) => [...list].sort(byJiraDesc).map((x, i) => ('no' in x ? { ...x, no: i + 1 } : x));
/**
 * Update terakhir: catatan History terbaru; bila tidak ada, baris PERTAMA Remark (format tracker
 * "13/11/26 : Live" → tanggal 13 Nov 2026, isi "Live").
 */
function latestUpdate(p) {
  const lu = lastUpdate(p);
  if (lu) return { tgl: dl(lu.createdAt), isi: lu.note };
  const line = String(p.remark || '').split(/\r?\n/).map((x) => x.trim()).find(Boolean) || '';
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*[:\-–]?\s*(.*)$/.exec(line);
  if (!m) return { tgl: '', isi: line };
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return { tgl: dl(`${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`), isi: m[4] };
}
const num = (v) => (Number(v) ? number(v) : '0');

/**
 * Data laporan. Untuk "Semua client" ikut dibuat data per client (perClient) — dipakai slide
 * bertanda {{per_client}} dan list {{client.*}}.
 */
export function buildData(filter, liveStatuses = [], { recentMonths = 0 } = {}) {
  const cutoff = recentCutoff(filter, recentMonths);
  const data = buildOne(filter, liveStatuses, cutoff);
  const ids = filter.clientId
    ? [filter.clientId]
    : [...new Set([...report.select(filter).map((p) => p.clientId), ...report.select({ ...filter, from: '', scope: '' }).filter((p) => !master.isClosed(p.status) && !isFinishStatus(p.status)).map((p) => p.clientId), ...report.liveChanges({ ...filter, statuses: liveStatuses }).filter((x) => !cutoff || x.at.slice(0, 10) >= cutoff).map((x) => x.p.clientId), ...attention.forReport(filter).map((a) => a.clientId)])].sort((a, b) => clients.nameOf(a).localeCompare(clients.nameOf(b)));
  const per = filter.clientId ? [data] : ids.map((cid) => buildOne({ ...filter, clientId: cid }, liveStatuses, cutoff));
  data.perClient = filter.clientId ? [] : per;
  data.scalars.jumlah_client = num(ids.length);
  data.lists.client = per.map((d, i) => ({ no: i + 1, nama: d.scalars.client, kode: clients.get(ids[i])?.code || '', ...Object.fromEntries(['total_tiket', 'total_cr', 'total_prl', 'belum_selesai', 'belum_selesai_cr', 'belum_selesai_prl', 'selesai', 'prl_lewat_sla', 'jumlah_live', 'jumlah_attention', 'mandays', 'revenue', 'gross_profit'].map((k) => [k, d.scalars[k]])) }));
  per.forEach((d) => {
    d.scalars.jumlah_client = '1';
    d.lists.client = [];
  });
  return data;
}

/**
 * Batas tanggal "N bulan terakhir" untuk slide Jira Live / Closed: dihitung mundur dari akhir
 * periode laporan (atau hari ini bila akhir periode kosong / di masa depan). '' = tanpa batas.
 */
export function recentCutoff(filter = {}, months = 0) {
  if (!months) return '';
  const ref = filter.to && filter.to < today() ? filter.to : today();
  const d = new Date(`${ref}T00:00:00`);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Status yang berarti sudah Live / Closed / selesai. */
const isFinishStatus = (n) => master.isClosed(n) || /^(live|clos)/i.test(String(n || '').trim());

/**
 * Tanggal tiket mencapai status sekarang: perubahan status terakhir di History; cadangan Selesai Aktual,
 * solusi permanen, lalu tanggal BAST. Tanpa tanggal sama sekali → '0000-00-00' (dianggap lama).
 */
function reachedAt(p) {
  const h = projects.history(p.id).find((x) => (x.changes || []).some((c) => c.field === 'status' && c.to === p.status));
  return (h?.createdAt || p.endDate || p.permDoneAt || p.bastDate || '0000-00-00').slice(0, 10);
}

function buildOne(filter, liveStatuses = [], cutoff = '') {
  const rows = report.select(filter);
  const att = attention.forReport(filter);
  const prl = rows.filter(sla.applies);
  const cr = rows.filter((p) => !sla.applies(p));
  const sum = (list, f) => list.reduce((s, p) => s + (Number(p[f]) || 0), 0);
  const live = report.liveChanges({ ...filter, statuses: liveStatuses }).filter((x) => !cutoff || x.at.slice(0, 10) >= cutoff);
  const base = (p, i) => {
    const lu = latestUpdate(p);
    const done = isFinishStatus(p.status) ? reachedAt(p) : '';
    return { no: i + 1, jira: p.jiraNo || p.code, nama: p.title || p.outstanding || '', client: clients.nameOf(p.clientId), tipe: p.type || '', modul: p.module || '', pic_bank: p.picBank || '', pic_mlpt: p.picMlpt || '', status: p.status || '', _done: done, submit: dl(submitOf(p).date), update: lu.isi, tgl_update: lu.tgl, remark: p.remark || '', tgl_live: done ? dl(done) : '' };
  };
  const updates = rows
    .flatMap((p) => projects.history(p.id).filter((h) => h.action === 'note' && h.note && inRange(h.createdAt.slice(0, 10), filter)).map((h) => ({ h, p })))
    .sort((a, b) => b.h.createdAt.localeCompare(a.h.createdAt));
  const crItem = (p, i) => ({ ...base(p, i), start: dl(p.startDate), target: dl(p.target), selesai: dl(p.endDate), mandays: master.isNoCost(p.type) ? '' : num(p.mandays), revenue: master.isNoCost(p.type) ? '' : rupiah(p.revenue) });
  const prlItem = (p, i) => {
    const st = sla.status(p);
    return { ...base(p, i), prioritas: p.priority || '', lapor: p.reportedAt ? dateTimeLabel(p.reportedAt) : '', batas_sementara: p.slaTempDue ? dateTimeLabel(p.slaTempDue) : '', sla_sementara: st.temp.label || '', batas_permanen: p.slaPermDue ? dateTimeLabel(p.slaPermDue) : '', sla_permanen: st.perm.label || '' };
  };
  // tiket yang Live / Closed dalam periode — SAMA PERSIS dengan daftar Jira Live / Closed
  // (riwayat perubahan status), tidak terpengaruh tanggal lapor / mulai maupun filter "Belum selesai saja"
  const finish = [...new Set([...master.statusNames().filter(isFinishStatus), ...liveStatuses])];
  const done = report
    .liveChanges({ ...filter, statuses: finish })
    .filter((x) => !cutoff || x.at.slice(0, 10) >= cutoff)
    .sort((a, b) => clients.nameOf(a.p.clientId).localeCompare(clients.nameOf(b.p.clientId)) || b.at.localeCompare(a.at));
  // status di slide = status Live / Closed yang dicapai (walau sesudahnya status berubah lagi)
  const doneItem = (make) => (x, i) => ({ ...make(x.p, i), status: x.to, _done: x.at.slice(0, 10), tgl_live: dl(x.at) });
  const inRows = new Set(rows.map((p) => p.id));
  const carry = filter.from ? report.select({ ...filter, from: '', scope: '' }).filter((p) => !inRows.has(p.id) && !isFinishStatus(p.status)) : [];
  // tiket aktif (belum selesai): dalam periode + carry over dari sebelum periode
  const active = [...rows, ...carry].filter((p) => !master.isClosed(p.status) && !isFinishStatus(p.status));
  const slaRows = master.prlPriorities().map((pr) => {
    const list = prl.filter((p) => p.priority === pr && p.slaPermDue);
    const s = list.map((p) => sla.status(p).perm.key);
    const c = (k) => s.filter((x) => x === k).length;
    const judged = c('met') + c('breached') + c('overdue');
    return { prioritas: pr, jumlah: list.length, tercapai: c('met'), terlambat: c('breached'), lewat: c('overdue'), berjalan: c('open'), persen: judged ? `${Math.round((c('met') / judged) * 100)}%` : '-' };
  }).filter((r) => r.jumlah);

  return {
    clientId: filter.clientId || '',
    cutoff,
    scalars: {
      client: filter.clientId ? clients.nameOf(filter.clientId) : 'Semua client',
      periode: `${filter.from ? dateLabel(filter.from) : 'awal'} s/d ${filter.to ? dateLabel(filter.to) : 'sekarang'}`,
      dari: filter.from ? dateLabel(filter.from) : '',
      sampai: filter.to ? dateLabel(filter.to) : '',
      tanggal: dateLabel(today()),
      per_client: '',
      status_filter: 'Semua status',
      jumlah_project: num(cr.length),
      jumlah_prl: num(prl.length),
      jumlah_attention: num(att.filter((a) => !attention.isDone(a)).length),
      total_tiket: num(rows.length),
      total_cr: num(cr.length),
      total_prl: num(prl.length),
      belum_selesai: num(active.length),
      belum_selesai_cr: num(active.filter((p) => !sla.applies(p)).length),
      belum_selesai_prl: num(active.filter(sla.applies).length),
      selesai: num(rows.filter((p) => master.isClosed(p.status)).length),
      prl_lewat_sla: num(prl.filter((p) => ['overdue', 'breached'].includes(sla.status(p).perm.key)).length),
      jumlah_live: num(live.length),
      jumlah_update: num(updates.length),
      mandays: num(sum(cr, 'mandays')),
      revenue: rupiah(sum(cr, 'revenue')),
      gross_profit: rupiah(sum(cr, 'grossProfit')),
    },
    lists: {
      project: sortJira(cr.map(crItem)),
      prl: sortJira(prl.map(prlItem)),
      // tiket yang Live / Closed dalam periode (dan batas 1 bulan) — sumber slide {{status=Live, Closed}},
      // walau tanggal lapor / mulainya di luar periode (sama dengan daftar Jira Live / Closed)
      // tiket yang masih berjalan tetapi tanggalnya sebelum awal periode (carry over) — ikut di slide {{status=…}}
      projectCarry: carry.filter((p) => !sla.applies(p)).map(crItem),
      prlCarry: carry.filter(sla.applies).map(prlItem),
      projectDone: done.filter((x) => !sla.applies(x.p)).map(doneItem(crItem)),
      prlDone: done.filter((x) => sla.applies(x.p)).map(doneItem(prlItem)),
      live: sortJira(live.map((x, i) => ({ no: i + 1, jira: x.p.jiraNo || x.p.code, nama: x.p.title || x.p.outstanding || '', client: clients.nameOf(x.p.clientId), tipe: x.p.type || '', pic_mlpt: x.p.picMlpt || '', status_awal: x.from, status_akhir: x.to, alur: x.path, tanggal: dl(x.at) }))),
      update: updates.map(({ h, p }, i) => ({ no: i + 1, tanggal: dl(h.createdAt), jira: p.jiraNo || p.code, nama: p.title || p.outstanding || '', client: clients.nameOf(p.clientId), status: p.status || '', isi: h.note, oleh: h.byEmail || '' })),
      status: master.statusNames().map((n) => ({ nama: n, jumlah: rows.filter((p) => p.status === n).length })).filter((r) => r.jumlah),
      sla: slaRows,
      attention: att.map((a, i) => ({ no: i + 1, client: clients.nameOf(a.clientId), judul: a.title, detail: a.detail, tindak_lanjut: a.action, prioritas: a.priority, status: a.status, pic: a.pic, target: dl(a.dueDate), jira: projects.get(a.projectId)?.jiraNo || '', dibuat: dl(a.createdAt), oleh: a.createdBy || '', selesai: dl(a.doneAt) })),
    },
  };
}

/* ---------- Isi template ---------- */

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const MARK_RE = /\{\{\s*per_client\s*\}\}/;
const STATUS_RE = /\{\{\s*status\s*=\s*([^}]*)\}\}/i;

/**
 * Kata di {{status=…}} → nama status: kata yang sama persis dengan nama status (tanpa beda huruf
 * besar/kecil) dipakai persis; selain itu semua status yang MENGANDUNG kata itu.
 * Mis. "Development" → "Under Development"; "Live" → "Live" saja (bukan "Waiting Live").
 */
export function matchStatuses(words) {
  const names = master.statusNames();
  const out = new Set();
  String(words || '')
    .split(/[,;&/]|\bdan\b/i)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .forEach((w) => {
      const exact = names.filter((n) => n.toLowerCase() === w);
      (exact.length ? exact : names.filter((n) => n.toLowerCase().includes(w))).forEach((n) => out.add(n));
    });
  return [...out];
}

/** Data dengan list project/prl/update hanya untuk status tertentu (filter slide). */
function byStatus(g, statuses) {
  if (!statuses) return g;
  const set = new Set(statuses);
  // status Live / Closed diambil dari tiket yang Live / Closed dalam periode (dan batas 1 bulan);
  // status lain dari tiket laporan biasa
  const pick = (list, doneList = [], carryList = []) => [...[...list, ...carryList].filter((x) => set.has(x.status) && !x._done), ...doneList.filter((x) => set.has(x.status))];
  const renum = (list) => list.map((x, i) => ('no' in x ? { ...x, no: i + 1 } : x));
  const lists = { ...g.lists, project: sortJira(pick(g.lists.project, g.lists.projectDone, g.lists.projectCarry)), prl: sortJira(pick(g.lists.prl, g.lists.prlDone, g.lists.prlCarry)), update: renum(g.lists.update.filter((x) => set.has(x.status))) };
  return { ...g, lists, scalars: { ...g.scalars, status_filter: statuses.join(', ') || '(status tidak ditemukan)', jumlah_project: num(lists.project.length), jumlah_prl: num(lists.prl.length) } };
}

/** Ambil penanda {{status=…}} dari slide (dihapus dari slide). null = tidak ada. */
function takeStatus(doc) {
  let found = null;
  [...doc.getElementsByTagNameNS(NS_A, 't')].forEach((t) => {
    const m = STATUS_RE.exec(t.textContent);
    if (!m) return;
    found = matchStatuses(m[1]);
    t.textContent = t.textContent.replace(new RegExp(STATUS_RE.source, 'gi'), '');
    let sp = t.parentNode;
    while (sp && sp.localName !== 'sp') sp = sp.parentNode;
    if (sp && !textOf(sp).trim()) sp.remove();
  });
  return found;
}
const LIST_RE = /\{\{\s*(\w+)\.(\w+)\s*\}\}/g;
const SCALAR_RE = /\{\{\s*(\w+)\s*\}\}/g;

const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const serialize = (doc) => new XMLSerializer().serializeToString(doc);
const textOf = (el) => [...el.getElementsByTagNameNS(NS_A, 't')].map((t) => t.textContent).join('');
const listsIn = (text) => [...text.matchAll(LIST_RE)].map((m) => m[1]);

/** Gabungkan run teks dalam paragraf yang berisi penanda (PowerPoint sering memecah "{{" jadi beberapa run). */
function mergeRuns(doc) {
  [...doc.getElementsByTagNameNS(NS_A, 'p')].forEach((p) => {
    const runs = [...p.childNodes].filter((n) => n.localName === 'r');
    if (runs.length < 2) return;
    const full = runs.map((r) => textOf(r)).join('');
    if (!full.includes('{{')) return;
    runs[0].getElementsByTagNameNS(NS_A, 't')[0].textContent = full;
    runs.slice(1).forEach((r) => r.remove());
  });
}

/** Ganti penanda di semua teks dalam elemen. item = data baris (untuk {{list.field}}). */
function fill(el, scalars, item = null, listName = '', lists = null) {
  [...el.getElementsByTagNameNS(NS_A, 't')].forEach((t) => {
    let s = t.textContent;
    if (item)
      s = s.replace(LIST_RE, (m, l, f) => {
        if (l === listName) return String(item[f] ?? '');
        // penanda list lain di baris yang sama (mis. {{live.tanggal}} di tabel CR) → data tiket yang sama
        if (lists?.[l]) return String(lists[l].find((x) => item.jira && x.jira === item.jira)?.[f] ?? '');
        return m;
      });
    s = s.replace(SCALAR_RE, (m, k) => (k in scalars ? String(scalars[k]) : m));
    setText(t, s);
  });
}

/** Isi teks; baris baru (Enter) → pindah baris (a:br) di PowerPoint. */
function setText(t, s) {
  const lines = String(s).split(/\r?\n/);
  t.textContent = lines[0];
  const r = t.parentNode;
  if (lines.length < 2 || r?.localName !== 'r' || !r.parentNode) return;
  const rPr = [...r.childNodes].find((n) => n.localName === 'rPr');
  let after = r;
  lines.slice(1).forEach((line) => {
    const br = r.ownerDocument.createElementNS(NS_A, 'a:br');
    if (rPr) br.appendChild(rPr.cloneNode(true));
    const nr = r.cloneNode(true);
    nr.getElementsByTagNameNS(NS_A, 't')[0].textContent = line;
    after.parentNode.insertBefore(br, after.nextSibling);
    br.parentNode.insertBefore(nr, br.nextSibling);
    after = nr;
  });
}

/** Isi satu slide. chunks = { list: items untuk slide ini }. */
function fillSlide(doc, data, chunks) {
  // 1) baris tabel ber-penanda list → diulang
  [...doc.getElementsByTagNameNS(NS_A, 'tr')].forEach((tr) => {
    const names = listsIn(textOf(tr));
    if (!names.length) return;
    const name = names[0];
    const items = chunks[name] ?? data.lists[name] ?? [];
    if (!items.length) {
      const row = tr.cloneNode(true);
      fill(row, data.scalars, {}, name, data.lists);
      const firstT = row.getElementsByTagNameNS(NS_A, 't')[0];
      if (firstT) firstT.textContent = 'Tidak ada data';
      tr.parentNode.insertBefore(row, tr);
    }
    items.forEach((item) => {
      const row = tr.cloneNode(true);
      fill(row, data.scalars, item, name, { ...data.lists, ...chunks });
      tr.parentNode.insertBefore(row, tr);
    });
    tr.remove();
  });
  // 2) paragraf (di luar tabel) ber-penanda list → diulang per item sebagai satu blok:
  //    dari paragraf pertama s/d terakhir yang memakai list yang sama dalam satu kotak teks
  //    (judul/subjudul di antaranya, mis. "Kondisi" / "Tindak Lanjut", ikut diulang per item)
  [...doc.getElementsByTagNameNS(NS_A, 'p')].forEach((p) => {
    if (!p.parentNode) return;
    const names = listsIn(textOf(p));
    if (!names.length) return;
    const name = names[0];
    const sibs = [...p.parentNode.childNodes].filter((n) => n.localName === 'p');
    const start = sibs.indexOf(p);
    let end = start;
    sibs.forEach((q, i) => { if (i > start && listsIn(textOf(q)).includes(name)) end = i; });
    const block = sibs.slice(start, end + 1);
    const items = chunks[name] ?? data.lists[name] ?? [];
    const anchor = block[block.length - 1].nextSibling;
    const parent = p.parentNode;
    if (!items.length) {
      const row = p.cloneNode(true);
      [...row.getElementsByTagNameNS(NS_A, 't')].forEach((t, i) => (t.textContent = i ? '' : 'Tidak ada data'));
      parent.insertBefore(row, anchor);
    }
    items.forEach((item, idx) => {
      block.forEach((q) => {
        const row = q.cloneNode(true);
        // penomoran otomatis (1., 2., …) dilanjutkan antar blok
        if (block.length > 1) [...row.getElementsByTagNameNS(NS_A, 'buAutoNum')].forEach((bu) => bu.setAttribute('startAt', String((Number(bu.getAttribute('startAt')) || 1) + idx)));
        if (listsIn(textOf(row)).length) fill(row, data.scalars, item, name);
        parent.insertBefore(row, anchor);
      });
    });
    block.forEach((q) => q.remove());
  });
  // 3) penanda tunggal
  fill(doc.documentElement, data.scalars);
}

/** Slide bertanda {{per_client}}? Penanda dihapus; kotak teks yang jadi kosong ikut dihapus. */
function takeMarker(doc) {
  let found = false;
  [...doc.getElementsByTagNameNS(NS_A, 't')].forEach((t) => {
    if (!MARK_RE.test(t.textContent)) return;
    found = true;
    t.textContent = t.textContent.replace(new RegExp(MARK_RE.source, 'g'), '');
    let sp = t.parentNode;
    while (sp && sp.localName !== 'sp') sp = sp.parentNode;
    if (sp && !textOf(sp).trim()) sp.remove();
  });
  return found;
}

/** Daftar list yang dipakai di TABEL slide ini (untuk lanjut ke slide berikutnya). */
function tableLists(doc) {
  return [...new Set([...doc.getElementsByTagNameNS(NS_A, 'tr')].flatMap((tr) => listsIn(textOf(tr))))];
}

const chunk = (arr, n) => (arr.length ? Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n)) : [[]]);

const NS_PIC = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const LOGO_RE = /\{\{\s*logo\s*\}\}/i;
const IMG_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

/** Ukuran PNG (px) dari header IHDR data URL. */
function pngSize(dataUrl) {
  const b = atob(dataUrl.split(',')[1].slice(0, 64));
  const u = (i) => (b.charCodeAt(i) << 24) | (b.charCodeAt(i + 1) << 16) | (b.charCodeAt(i + 2) << 8) | b.charCodeAt(i + 3);
  return { w: u(16) || 1, h: u(20) || 1 };
}

/**
 * Gambar ber-Alt Text {{logo}} → logo client (rasio dijaga, di tengah kotak gambar asli).
 * Tanpa logo → gambar dihapus. Mengembalikan rels slide (string) yang sudah ditambah relasi logo.
 */
function applyLogo(doc, relsXml, logo, addMedia) {
  const pics = [...doc.getElementsByTagNameNS(NS_PIC, 'pic')].filter((pic) => {
    const nv = pic.getElementsByTagNameNS(NS_PIC, 'cNvPr')[0];
    return nv && LOGO_RE.test(`${nv.getAttribute('descr') || ''} ${nv.getAttribute('title') || ''} ${nv.getAttribute('name') || ''}`);
  });
  if (!pics.length) return relsXml;
  if (!logo) {
    pics.forEach((pic) => pic.remove());
    return relsXml;
  }
  const r = parse(relsXml || `<Relationships xmlns="${NS_REL}"/>`);
  const used = new Set([...r.getElementsByTagNameNS(NS_REL, 'Relationship')].map((x) => x.getAttribute('Id')));
  let n = 1;
  while (used.has(`rIdLogo${n}`)) n++;
  const rid = `rIdLogo${n}`;
  const rel = r.createElementNS(NS_REL, 'Relationship');
  rel.setAttribute('Id', rid);
  rel.setAttribute('Type', IMG_REL);
  rel.setAttribute('Target', `../media/${addMedia(logo)}`);
  r.documentElement.appendChild(rel);
  const { w, h } = pngSize(logo);
  pics.forEach((pic) => {
    const blip = pic.getElementsByTagNameNS(NS_A, 'blip')[0];
    if (blip) {
      blip.setAttributeNS(NS_R, 'r:embed', rid);
      [...blip.childNodes].forEach((c) => c.localName === 'extLst' && c.remove()); // buang svgBlip dll.
    }
    const off = pic.getElementsByTagNameNS(NS_A, 'off')[0];
    const ext = pic.getElementsByTagNameNS(NS_A, 'ext')[0];
    if (off && ext) {
      const bw = Number(ext.getAttribute('cx'));
      const bh = Number(ext.getAttribute('cy'));
      const k = Math.min(bw / w, bh / h);
      const nw = Math.round(w * k);
      const nh = Math.round(h * k);
      off.setAttribute('x', String(Number(off.getAttribute('x')) + Math.round((bw - nw) / 2)));
      off.setAttribute('y', String(Number(off.getAttribute('y')) + Math.round((bh - nh) / 2)));
      ext.setAttribute('cx', String(nw));
      ext.setAttribute('cy', String(nh));
    }
    // crop gambar asli tidak berlaku untuk logo
    const src = pic.getElementsByTagNameNS(NS_A, 'srcRect')[0];
    if (src) src.remove();
  });
  return serialize(r);
}

/**
 * Buat file .pptx dari template + data. maxRows = maks baris tabel per slide (lebih → slide lanjutan).
 * Mengembalikan Blob.
 */
export async function render(templateData, data, { maxRows = 10, breakdown = true, skipEmpty = true } = {}) {
  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(templateData);
  const presPath = 'ppt/presentation.xml';
  const relsPath = 'ppt/_rels/presentation.xml.rels';
  const ctPath = '[Content_Types].xml';
  if (!zip.file(presPath)) throw new Error('File bukan template PowerPoint (.pptx) yang valid');
  const pres = parse(await zip.file(presPath).async('string'));
  const rels = parse(await zip.file(relsPath).async('string'));
  const ct = parse(await zip.file(ctPath).async('string'));

  const relById = new Map([...rels.getElementsByTagNameNS(NS_REL, 'Relationship')].map((r) => [r.getAttribute('Id'), r]));
  const sldIdLst = pres.getElementsByTagNameNS(NS_P, 'sldIdLst')[0];
  const sldIds = sldIdLst ? [...sldIdLst.getElementsByTagNameNS(NS_P, 'sldId')] : [];
  let nextSlideNo = Math.max(0, ...Object.keys(zip.files).map((f) => Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(f)?.[1] || 0))) + 1;
  let nextSldId = Math.max(255, ...sldIds.map((s) => Number(s.getAttribute('id')))) + 1;
  let nextRid = Math.max(0, ...[...relById.keys()].map((k) => Number(/\d+/.exec(k)?.[0] || 0))) + 1;
  let pages = 0;

  // 1) baca semua slide
  const items = [];
  for (const sid of sldIds) {
    const rel = relById.get(sid.getAttributeNS(NS_R, 'id'));
    if (!rel) continue;
    const path = 'ppt/' + rel.getAttribute('Target').replace(/^\/?ppt\//, '').replace(/^\.\//, '');
    const xml = await zip.file(path)?.async('string');
    if (!xml) continue;
    const doc = parse(xml);
    mergeRuns(doc);
    const marked = takeMarker(doc);
    const statuses = takeStatus(doc);
    const relsXml = await zip.file(path.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels'))?.async('string');
    items.push({ sid, rel, path, marked, statuses, relsXml, tpl: serialize(doc), used: false });
  }

  // 2) kelompokkan: slide {{per_client}} yang berurutan = satu blok, diulang per client
  const perClient = breakdown && data.perClient?.length ? data.perClient : null;
  const blocks = [];
  items.forEach((it) => {
    const last = blocks[blocks.length - 1];
    if (perClient && it.marked && last?.marked) last.items.push(it);
    else blocks.push({ marked: Boolean(perClient && it.marked), items: [it] });
  });

  // logo client → file media (sekali per client)
  const media = new Map();
  const addMedia = (logo) => {
    if (!media.has(logo)) {
      const name = `clientlogo${media.size + 1}.png`;
      zip.file(`ppt/media/${name}`, logo.split(',')[1], { base64: true, createFolders: false });
      media.set(logo, name);
    }
    return media.get(logo);
  };
  if (![...ct.getElementsByTagNameNS(NS_CT, 'Default')].some((d) => d.getAttribute('Extension')?.toLowerCase() === 'png')) {
    const d = ct.createElementNS(NS_CT, 'Default');
    d.setAttribute('Extension', 'png');
    d.setAttribute('ContentType', 'image/png');
    ct.documentElement.insertBefore(d, ct.documentElement.firstChild);
  }
  const relsPathOf = (path) => path.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels');

  const copySlide = (it, xml, slideRels) => {
    const no = nextSlideNo++;
    zip.file(`ppt/slides/slide${no}.xml`, xml);
    if (slideRels) {
      const r = parse(slideRels);
      [...r.getElementsByTagNameNS(NS_REL, 'Relationship')].filter((x) => /notesSlide$/.test(x.getAttribute('Type'))).forEach((x) => x.remove());
      zip.file(`ppt/slides/_rels/slide${no}.xml.rels`, serialize(r));
    }
    const o = ct.createElementNS(NS_CT, 'Override');
    o.setAttribute('PartName', `/ppt/slides/slide${no}.xml`);
    o.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml');
    ct.documentElement.appendChild(o);
    const rid = `rId${nextRid++}`;
    const nr = rels.createElementNS(NS_REL, 'Relationship');
    nr.setAttribute('Id', rid);
    nr.setAttribute('Type', it.rel.getAttribute('Type'));
    nr.setAttribute('Target', `slides/slide${no}.xml`);
    rels.documentElement.appendChild(nr);
    const ns = pres.createElementNS(NS_P, 'p:sldId');
    ns.setAttribute('id', String(nextSldId++));
    ns.setAttributeNS(NS_R, 'r:id', rid);
    return ns;
  };

  // 3) isi & susun ulang urutan slide
  for (const block of blocks) {
    let anchor = block.items[0].sid.previousSibling;
    block.items.forEach((it) => it.sid.remove());
    const place = (node) => {
      sldIdLst.insertBefore(node, anchor ? anchor.nextSibling : sldIdLst.firstChild);
      anchor = node;
    };
    for (const g0 of block.marked ? perClient : [data]) {
      for (const it of block.items) {
        const g = byStatus(g0, it.statuses);
        const d0 = parse(it.tpl);
        const paged = tableLists(d0)[0];
        // slide per status yang tidak ada tiketnya dilewati (opsional)
        const used = listsIn(textOf(d0.documentElement));
        if (skipEmpty && it.statuses && ['project', 'prl', 'update'].some((k) => used.includes(k)) &&
          !used.some((k) => ['project', 'prl', 'update'].includes(k) && g.lists[k].length)) continue;
        // slide Need Attention tanpa catatan juga dilewati
        if (skipEmpty && used.includes('attention') && !g.lists.attention.length) continue;
        const parts = paged ? chunk(g.lists[paged] || [], Math.max(1, maxRows)) : [null];
        parts.forEach((part) => {
          const d = parse(it.tpl);
          fillSlide(d, g, paged ? { [paged]: part } : {});
          const slideRels = applyLogo(d, it.relsXml, clients.get(g.clientId)?.logo || '', addMedia);
          const xml = serialize(d);
          if (!it.used) {
            it.used = true;
            zip.file(it.path, xml);
            if (slideRels) zip.file(relsPathOf(it.path), slideRels);
            place(it.sid);
          } else place(copySlide(it, xml, slideRels));
          pages++;
        });
      }
    }
  }
  // slide template yang tidak terpakai (semua kosong & dilewati) dibuang dari file
  items.filter((it) => !it.used).forEach((it) => {
    zip.remove(it.path);
    zip.remove(it.path.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels'));
    [...ct.getElementsByTagNameNS(NS_CT, 'Override')].filter((o) => o.getAttribute('PartName') === '/' + it.path).forEach((o) => o.remove());
    it.rel.remove();
  });
  if (!sldIdLst.getElementsByTagNameNS(NS_P, 'sldId').length) throw new Error('Semua slide kosong — tidak ada data untuk filter ini');
  zip.file(presPath, serialize(pres));
  zip.file(relsPath, serialize(rels));
  zip.file(ctPath, serialize(ct));
  // entri folder kosong (dibuat otomatis JSZip) tidak dibutuhkan file .pptx
  Object.keys(zip.files).filter((n) => zip.files[n].dir).forEach((n) => delete zip.files[n]);
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
  return { blob, pages };
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

export const fileName = (filter) => `Laporan-${filter.clientId ? clients.get(filter.clientId)?.code || 'client' : 'Semua'}-${today()}.pptx`;
