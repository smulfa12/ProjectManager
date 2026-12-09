/**
 * Object Service — Versioning Object per client (migrasi 018).
 *
 *  - Latest Version (pm_objects): versi terakhir tiap object, kunci = Library + Nama Object + Type.
 *  - Perubahan per tiket PRL/CR (pm_object_changes): diinput dari tab Object di detail tiket
 *    (paste tabel), PENDING sampai tiket Live / Closed, lalu diterapkan ke Latest Version.
 *  - Rekon bulanan (pm_object_recons): upload Excel daftar SEMUA object di server, dibandingkan
 *    dengan Latest Version: Sama / Berubah tercatat / Berubah tanpa tiket / Baru / Tidak ada di Excel.
 *
 * Tanggal disimpan YYYY-MM-DD, jam HH:MM:SS; tampil DD/MM/YY & HH:MM:SS.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as projects from './project.service.js';
import * as master from './master.service.js';
import * as excel from './excel.service.js';
import * as db from './database.service.js';

/* ---------- Format tanggal & jam ---------- */

const pad = (v, n = 2) => String(v).padStart(n, '0');
/** Tahun 2 digit → 4 digit (70–99 → 19xx, selain itu 20xx). */
const year4 = (yy) => (String(yy).length === 4 ? String(yy) : Number(yy) >= 70 ? `19${pad(yy)}` : `20${pad(yy)}`);
const validDate = (y, m, d) => {
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  return dt.getFullYear() === Number(y) && dt.getMonth() === Number(m) - 1 && dt.getDate() === Number(d);
};
const iso = (y, m, d) => (validDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null);
const digits6 = (v) => {
  if (v === '' || v == null) return '';
  const s = txt(v).replace(/\.0+$/, '');
  return /^\d{1,6}$/.test(s) ? s.padStart(6, '0') : null;
};
const fromDateObj = (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : null);

/** Excel rekon: Source date YYMMDD. '' = kosong, null = tidak valid. */
export function parseYYMMDD(v) {
  if (v instanceof Date) return fromDateObj(v);
  const s = digits6(v);
  if (s === '' || s === null) return s;
  return iso(year4(s.slice(0, 2)), s.slice(2, 4), s.slice(4, 6));
}
/** Excel rekon: Creation date MMDDYY. */
export function parseMMDDYY(v) {
  if (v instanceof Date) return fromDateObj(v);
  const s = digits6(v);
  if (s === '' || s === null) return s;
  return iso(year4(s.slice(4, 6)), s.slice(0, 2), s.slice(2, 4));
}
/** Jam HHMMSS / HH:MM:SS / H:MM:SS → HH:MM:SS. */
export function parseTime(v) {
  if (v === '' || v == null) return '';
  if (v instanceof Date) return `${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`;
  if (typeof v === 'number' && v > 0 && v < 1) {
    const s = Math.round(v * 86400);
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }
  const t = String(v).trim();
  let m = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/.exec(t);
  if (!m) {
    const s = digits6(t);
    if (!s) return null;
    m = [s, s.slice(0, 2), s.slice(2, 4), s.slice(4, 6)];
  }
  const [h, mi, se = '00'] = [m[1], m[2], m[3] || '00'];
  return Number(h) < 24 && Number(mi) < 60 && Number(se) < 60 ? `${pad(h)}:${pad(mi)}:${pad(se)}` : null;
}
/** Tabel tiket: DD/MM/YY (juga DD/MM/YYYY, YYYY-MM-DD). */
export function parseDMY(v) {
  if (v === '' || v == null) return '';
  if (v instanceof Date) return fromDateObj(v);
  const t = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return iso(m[1], m[2], m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (m) return iso(year4(m[3]), m[2], m[1]);
  return null;
}
/** YYYY-MM-DD → DD/MM/YY */
export const fmtDate = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '');
export const fmtStamp = (d, t) => [fmtDate(d), t || ''].filter(Boolean).join(' ');

/* ---------- Kunci & status ---------- */

/** Teks bersih: tanpa karakter NUL / kontrol (sering ada di export object), spasi dirapikan. */
const txt = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').trim();
const norm = (s) => txt(s).toUpperCase();
export const keyOf = (o) => `${norm(o.library)}|${norm(o.name)}|${norm(o.type)}`;
const stamp = (o) => `${o.sourceDate || ''}T${o.sourceTime || ''}`;
const sameSource = (a, b) => (a.sourceDate || '') === (b.sourceDate || '') && (a.sourceTime || '') === (b.sourceTime || '');
const sameCreation = (a, b) => (a.createdDate || '') === (b.createdDate || '') && (a.createdTime || '') === (b.createdTime || '');

/** Tiket sudah di produksi (Live / Closed / Done) → perubahan object diterapkan ke Latest Version. */
export const isLive = (status) => /^(live|clos)/i.test(String(status || '').trim()) || (master.isClosed(status) && !/cancel|batal/i.test(status));

/* ---------- Baca ---------- */

const allowed = () => new Set(auth.allowedClientIds());
const TABLE_KEYS = ['objects', 'objectChanges', 'objectRecons'];
/** Muat data object satu client dari database (data besar → tidak ikut dimuat saat login). */
export const load = (clientId, onProgress) => Promise.all(TABLE_KEYS.map((k) => store.ensure(k, clientId, k === 'objects' ? onProgress : undefined)));

/** Detail rekon (tidak ikut dimuat di daftar riwayat) — diambil saat rekon dibuka. */
export async function reconDetails(recon) {
  if (!recon?._lite) return recon;
  const details = await db.fetchField('objectRecons', recon.id, 'details');
  store.patchMemory('objectRecons', recon.id, { details: details || [], _lite: false });
  return store.get('objectRecons', recon.id);
}
export const isLoaded = (clientId) => TABLE_KEYS.every((k) => store.isLoaded(k, clientId));
export const latest = (clientId) => store.filter('objects', (o) => o.clientId === clientId);
export const latestMap = (clientId) => new Map(latest(clientId).map((o) => [keyOf(o), o]));

/** Perubahan object; filter { clientId, projectId, key }. Terbaru dulu. */
export function changes({ clientId = '', projectId = '', key = '' } = {}) {
  const ok = allowed();
  return store
    .filter('objectChanges', (c) => ok.has(c.clientId) && (!clientId || c.clientId === clientId) && (!projectId || c.projectId === projectId) && (!key || keyOf(c) === key))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || stamp(b).localeCompare(stamp(a)));
}
export const pendingChanges = (clientId) => changes({ clientId }).filter((c) => !c.appliedAt);
export const recons = (clientId) => store.filter('objectRecons', (r) => r.clientId === clientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/* ---------- Input dari tiket (paste tabel) ---------- */

/** Pecah teks tempelan (tab-separated, sel ber-Enter diapit tanda kutip). */
export function splitTsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = String(text || '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === '\t') (row.push(cell), (cell = ''));
    else if (ch === '\n') (row.push(cell), rows.push(row), (row = []), (cell = ''));
    else cell += ch;
  }
  if (cell !== '' || row.length) (row.push(cell), rows.push(row));
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

/** Kolom tabel object di tiket (urutan bawaan bila tanpa judul kolom). */
export const TICKET_COLUMNS = ['No.', 'Program', 'Type', 'Library', 'Creation Date', 'Creation Time', 'Source Date', 'Source Time', 'Previous Source Date', 'Previous Source Time', 'New / Modification', 'Object Description'];
const TICKET_KEYS = ['no', 'name', 'type', 'library', 'createdDate', 'createdTime', 'sourceDate', 'sourceTime', 'prevSourceDate', 'prevSourceTime', 'changeType', 'description'];

function ticketHeaderIndex(cells) {
  const h = cells.map((c) => String(c).toLowerCase().replace(/\s+/g, ' ').trim());
  if (!h.some((x) => /program|library|object/.test(x))) return null;
  const find = (fn) => h.findIndex(fn);
  return {
    no: find((x) => /^no\.?$/.test(x)),
    name: find((x) => /program|nama object|^object( name)?$/.test(x)),
    type: find((x) => /^(object )?type$/.test(x)),
    library: find((x) => /library/.test(x)),
    createdDate: find((x) => /creat.*date/.test(x)),
    createdTime: find((x) => /creat.*time/.test(x)),
    sourceDate: find((x) => /source date/.test(x) && !/prev/.test(x)),
    sourceTime: find((x) => /source time/.test(x) && !/prev/.test(x)),
    prevSourceDate: find((x) => /prev.*date/.test(x)),
    prevSourceTime: find((x) => /prev.*time/.test(x)),
    changeType: find((x) => /new|modif/.test(x)),
    description: find((x) => /desc/.test(x)),
  };
}

/** "New" / "Modification" dari teks bebas. */
const changeTypeOf = (v) => (/^\s*n/i.test(String(v || '')) ? 'New' : /^\s*m|mod/i.test(String(v || '')) ? 'Modification' : '');

/**
 * Teks tempelan → baris object. Tiap baris: data + errors[] (format salah).
 */
export function parsePaste(text) {
  const rows = splitTsv(text);
  if (!rows.length) return [];
  let idx = ticketHeaderIndex(rows[0]);
  let body = rows;
  if (idx) body = rows.slice(1);
  else {
    // tanpa judul kolom: urutan bawaan; kolom No. boleh tidak ikut
    const offset = rows[0].length < TICKET_COLUMNS.length && !/^\d+\.?$/.test(String(rows[0][0]).trim()) ? -1 : 0;
    idx = Object.fromEntries(TICKET_KEYS.map((k, i) => [k, k === 'no' && offset ? -1 : i + offset]));
  }
  const get = (r, k) => (idx[k] >= 0 ? txt(r[idx[k]]) : '');
  return body.map((r, i) => {
    const errors = [];
    const d = (k, label) => {
      const v = parseDMY(get(r, k));
      if (v === null) errors.push(`${label} "${get(r, k)}" bukan DD/MM/YY`);
      return v || '';
    };
    const t = (k, label) => {
      const v = parseTime(get(r, k));
      if (v === null) errors.push(`${label} "${get(r, k)}" bukan HH:MM:SS`);
      return v || '';
    };
    const row = {
      no: get(r, 'no') || String(i + 1),
      name: get(r, 'name').toUpperCase(),
      type: get(r, 'type').toUpperCase(),
      library: get(r, 'library').toUpperCase(),
      createdDate: d('createdDate', 'Creation Date'),
      createdTime: t('createdTime', 'Creation Time'),
      sourceDate: d('sourceDate', 'Source Date'),
      sourceTime: t('sourceTime', 'Source Time'),
      prevSourceDate: d('prevSourceDate', 'Previous Source Date'),
      prevSourceTime: t('prevSourceTime', 'Previous Source Time'),
      changeType: changeTypeOf(get(r, 'changeType')),
      description: get(r, 'description'),
    };
    if (!row.name) errors.push('Program / Nama Object kosong');
    if (!row.library) errors.push('Library kosong');
    if (!row.type) errors.push('Type kosong');
    if (!row.changeType) row.changeType = row.prevSourceDate ? 'Modification' : 'New';
    return { ...row, errors, warnings: [] };
  });
}

/**
 * Cek baris tempelan terhadap Latest Version & tiket lain:
 * previous source tidak sama, New padahal sudah ada, Modification padahal belum ada, konflik tiket lain.
 */
export function checkRows(projectId, rows) {
  const p = projects.get(projectId);
  const map = latestMap(p.clientId);
  const others = pendingChanges(p.clientId).filter((c) => c.projectId !== projectId);
  const seen = new Map();
  return rows.map((r) => {
    const warnings = [];
    const k = keyOf(r);
    const cur = map.get(k);
    if (seen.has(k)) warnings.push(`Object sama dengan baris No. ${seen.get(k)}`);
    seen.set(k, r.no);
    if (r.changeType === 'New' && cur) warnings.push(`Ditandai New, padahal sudah ada di Latest Version (source ${fmtStamp(cur.sourceDate, cur.sourceTime) || '-'})`);
    if (r.changeType === 'Modification' && !cur) warnings.push('Ditandai Modification, padahal belum ada di Latest Version');
    if (r.changeType === 'Modification' && cur && (r.prevSourceDate || r.prevSourceTime) && !sameSource({ sourceDate: r.prevSourceDate, sourceTime: r.prevSourceTime }, cur))
      warnings.push(`Previous Source ${fmtStamp(r.prevSourceDate, r.prevSourceTime)} ≠ Latest Version ${fmtStamp(cur.sourceDate, cur.sourceTime) || '-'} — kemungkinan ada perubahan lain di luar tiket ini`);
    const conflict = others.filter((c) => keyOf(c) === k).map((c) => projects.get(c.projectId)).filter((x) => x && !isLive(x.status));
    if (conflict.length) warnings.push(`Sedang diubah juga di tiket ${[...new Set(conflict.map((x) => x.jiraNo || x.code))].join(', ')} (belum Live) — konflik versi`);
    return { ...r, warnings };
  });
}

/** Simpan baris tempelan sebagai perubahan object tiket. Tiket sudah Live → langsung diterapkan. */
export async function saveChanges(projectId, rows) {
  const p = projects.get(projectId);
  if (!p) throw new Error('Tiket tidak ditemukan');
  if (!auth.canClient(p.clientId)) throw new Error('Anda tidak meng-handle client ini');
  await load(p.clientId);
  const valid = rows.filter((r) => !r.errors.length);
  if (!valid.length) throw new Error('Tidak ada baris yang valid');
  const now = new Date().toISOString();
  const by = auth.currentUser()?.email || '';
  const out = valid.map((r) => ({
    id: store.uid(), clientId: p.clientId, projectId, library: r.library, name: r.name, type: r.type, description: r.description,
    createdDate: r.createdDate, createdTime: r.createdTime, sourceDate: r.sourceDate, sourceTime: r.sourceTime,
    prevSourceDate: r.prevSourceDate, prevSourceTime: r.prevSourceTime, changeType: r.changeType, appliedAt: '', byEmail: by, createdAt: now, updatedAt: now,
  }));
  await store.bulkAdd('objectChanges', out);
  const applied = isLive(p.status) ? await applyProject(projectId) : 0;
  return { saved: out.length, applied };
}

export async function removeChange(id) {
  const c = store.get('objectChanges', id);
  if (!c) return;
  if (c.appliedAt && !auth.isAdmin()) throw new Error('Perubahan yang sudah diterapkan ke Latest Version hanya bisa dihapus admin');
  await store.remove('objectChanges', id);
}

/**
 * Terapkan perubahan PENDING tiket ke Latest Version (dipanggil saat tiket Live / Closed).
 * Versi di Latest Version yang lebih baru (source date/time) tidak ditimpa.
 */
export async function applyProject(projectId) {
  const p = projects.get(projectId);
  if (!p || !isLive(p.status)) return 0;
  await load(p.clientId);
  const pend = store.filter('objectChanges', (c) => c.projectId === projectId && !c.appliedAt).sort((a, b) => stamp(a).localeCompare(stamp(b)));
  if (!pend.length) return 0;
  const now = new Date().toISOString();
  const map = latestMap(p.clientId);
  const upd = new Map();
  pend.forEach((c) => {
    const k = keyOf(c);
    const cur = upd.get(k) || map.get(k);
    if (cur && stamp(cur) > stamp(c)) return; // versi di Latest Version lebih baru
    upd.set(k, {
      ...(cur || { id: store.uid(), clientId: p.clientId, attribute: '', createdBy: '', createdAt: now, reconAt: '' }),
      library: c.library, name: c.name, type: c.type, description: c.description || cur?.description || '',
      createdDate: c.createdDate || cur?.createdDate || '', createdTime: c.createdTime || cur?.createdTime || '',
      sourceDate: c.sourceDate, sourceTime: c.sourceTime, projectId, origin: 'ticket', updatedAt: now,
    });
  });
  if (upd.size) await store.bulkAdd('objects', [...upd.values()]);
  await store.bulkAdd('objectChanges', pend.map((c) => ({ ...c, appliedAt: now, updatedAt: now })));
  return pend.length;
}

/** Terapkan semua tiket Live yang masih punya perubahan pending (mis. setelah status diubah). */
export async function applyAllLive(clientId = '') {
  const ids = [...new Set(store.filter('objectChanges', (c) => !c.appliedAt && (!clientId || c.clientId === clientId)).map((c) => c.projectId))];
  let n = 0;
  for (const id of ids) if (isLive(projects.get(id)?.status) && auth.canClient(projects.get(id).clientId)) n += await applyProject(id);
  return n;
}

/* ---------- Rekon bulanan (upload Excel) ---------- */

export const RECON_COLUMNS = ['Library', 'Nama Object', 'Object Type', 'Object Attribute', 'Text Description', 'Creation Date (MMDDYY)', 'Creation Time (HHMMSS)', 'Source Date (YYMMDD)', 'Source Time (HHMMSS)', 'Created by User'];

export const RECON_STATUS = [
  { key: 'same', label: 'Sama', icon: '✅', tone: 'green' },
  { key: 'tracked', label: 'Berubah, tercatat di tiket', icon: '🟢', tone: 'teal' },
  { key: 'untracked', label: 'Berubah tanpa tiket', icon: '🔴', tone: 'red' },
  { key: 'new', label: 'Object baru', icon: '🆕', tone: 'blue' },
  { key: 'missing', label: 'Tidak ada di Excel', icon: '⚠️', tone: 'amber' },
];
export const reconStatusOf = (k) => RECON_STATUS.find((s) => s.key === k) || RECON_STATUS[0];

/** Unduh template Excel rekon (kolom teks supaya nol di depan tidak hilang). */
export async function downloadTemplate() {
  const wb = await excel.workbook();
  const X = window.XLSX;
  const aoa = [RECON_COLUMNS, ['MYLIB', 'PGM001', '*PGM', 'RPGLE', 'Contoh program (hapus baris ini)', '120926', '143015', '261209', '101500', 'USER01']];
  const ws = X.utils.aoa_to_sheet(aoa);
  for (let r = 1; r <= 2000; r++)
    for (let c = 0; c < RECON_COLUMNS.length; c++) {
      const ref = X.utils.encode_cell({ r, c });
      if (!ws[ref]) ws[ref] = { t: 's', v: '' };
      ws[ref].t = 's';
      ws[ref].z = '@';
    }
  ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 2000, c: RECON_COLUMNS.length - 1 } });
  ws['!cols'] = [12, 14, 12, 14, 36, 22, 22, 20, 20, 16].map((wch) => ({ wch }));
  X.utils.book_append_sheet(wb, ws, 'Object');
  const info = X.utils.aoa_to_sheet([
    ['Petunjuk'],
    ['Isi SEMUA object di library (bukan hanya yang berubah). Satu baris = satu object.'],
    ['Creation Date: MMDDYY (mis. 120926 = 9 Des 2026) · Creation Time: HHMMSS (143015 = 14:30:15)'],
    ['Source Date: YYMMDD (mis. 261209 = 9 Des 2026) · Source Time: HHMMSS'],
    ['Kolom bertipe teks supaya angka 0 di depan tidak hilang. Hapus baris contoh sebelum upload.'],
  ]);
  info['!cols'] = [{ wch: 100 }];
  X.utils.book_append_sheet(wb, info, 'Petunjuk');
  excel.download(wb, 'Template-Rekon-Object.xlsx');
}

function reconHeaderIndex(cells) {
  const h = cells.map((c) => String(c).toLowerCase().replace(/\s+/g, ' ').trim());
  if (!h.some((x) => /library/.test(x))) return null;
  const find = (fn) => h.findIndex(fn);
  const idx = {
    library: find((x) => /library/.test(x)),
    type: find((x) => /type/.test(x)),
    attribute: find((x) => /attrib/.test(x)),
    description: find((x) => /desc|^text/.test(x)),
    createdDate: find((x) => /creat.*date/.test(x)),
    createdTime: find((x) => /creat.*time/.test(x)),
    sourceDate: find((x) => /source.*date/.test(x)),
    sourceTime: find((x) => /source.*time/.test(x)),
    createdBy: find((x) => /created by|user/.test(x)),
  };
  idx.name = find((x, i) => /object|objek|program|^nama/.test(x) && !Object.values(idx).includes(i));
  return idx;
}

/** Baca file Excel rekon → { rows, errors }. */
export async function readRecon(file) {
  const sheets = await excel.readFile(file);
  for (const sh of sheets) {
    const hi = sh.rows.findIndex((r) => reconHeaderIndex(r));
    if (hi < 0) continue;
    const idx = reconHeaderIndex(sh.rows[hi]);
    if (idx.name < 0) throw new Error('Kolom "Nama Object" tidak ditemukan di file');
    const rows = [];
    const errors = [];
    sh.rows.slice(hi + 1).forEach((r, i) => {
      const g = (k) => (idx[k] >= 0 ? r[idx[k]] : '');
      const name = norm(g('name'));
      const library = norm(g('library'));
      if (!name && !library) return;
      if (/hapus baris ini/i.test(String(g('description') ?? ''))) return; // baris contoh template
      const line = hi + i + 2;
      const val = (k, fn, label) => {
        const v = fn(g(k));
        if (v === null) errors.push(`Baris ${line}: ${label} "${g(k)}" tidak valid`);
        return v || '';
      };
      rows.push({
        library, name, type: norm(g('type')), attribute: txt(g('attribute')), description: txt(g('description')),
        createdDate: val('createdDate', parseMMDDYY, 'Creation Date (MMDDYY)'), createdTime: val('createdTime', parseTime, 'Creation Time (HHMMSS)'),
        sourceDate: val('sourceDate', parseYYMMDD, 'Source Date (YYMMDD)'), sourceTime: val('sourceTime', parseTime, 'Source Time (HHMMSS)'),
        createdBy: txt(g('createdBy')),
      });
    });
    return { rows, errors, sheet: sh.name };
  }
  throw new Error('Kolom "Library" tidak ditemukan — pakai template rekon');
}

/** Bandingkan isi Excel dengan Latest Version client. */
export function reconcile(clientId, rows) {
  const map = latestMap(clientId);
  const baseline = map.size === 0;
  const byKey = new Map();
  changes({ clientId }).forEach((c) => byKey.set(keyOf(c), [...(byKey.get(keyOf(c)) || []), c]));
  const seen = new Set();
  const out = rows.map((e) => {
    const k = keyOf(e);
    seen.add(k);
    const cur = map.get(k) || null;
    const ticket = (byKey.get(k) || []).find((c) => sameSource(c, e) && (!e.createdDate || !c.createdDate || sameCreation(c, e))) || (byKey.get(k) || []).find((c) => sameSource(c, e)) || null;
    let status;
    if (!cur) status = 'new';
    else if (sameSource(cur, e) && sameCreation(cur, e)) status = 'same';
    else status = ticket ? 'tracked' : 'untracked';
    return { ...e, key: k, status, cur, ticket };
  });
  const missing = baseline ? [] : [...map.values()].filter((o) => !seen.has(keyOf(o))).map((o) => ({ ...o, key: keyOf(o), status: 'missing', cur: o, ticket: null }));
  const all = [...out, ...missing];
  const summary = Object.fromEntries(RECON_STATUS.map((s) => [s.key, all.filter((r) => r.status === s.key).length]));
  summary.total = rows.length;
  summary.baseline = baseline;
  summary.newTracked = out.filter((r) => r.status === 'new' && r.ticket).length;
  return { rows: all, summary, baseline };
}

const compact = (r) => ({
  s: r.status, l: r.library, n: r.name, t: r.type, a: r.attribute || r.cur?.attribute || '', d: r.description || r.cur?.description || '',
  e: r.status === 'missing' ? null : [r.createdDate, r.createdTime, r.sourceDate, r.sourceTime, r.createdBy],
  c: r.cur ? [r.cur.createdDate, r.cur.createdTime, r.cur.sourceDate, r.cur.sourceTime] : null,
  p: r.ticket?.projectId || '',
});
/** Detail rekon tersimpan → baris tampilan. */
export const expand = (x) => ({
  status: x.s, library: x.l, name: x.n, type: x.t, attribute: x.a, description: x.d,
  createdDate: x.e?.[0] || '', createdTime: x.e?.[1] || '', sourceDate: x.e?.[2] || '', sourceTime: x.e?.[3] || '', createdBy: x.e?.[4] || '',
  cur: x.c ? { createdDate: x.c[0], createdTime: x.c[1], sourceDate: x.c[2], sourceTime: x.c[3] } : null,
  ticket: x.p ? { projectId: x.p } : null,
});

/** Simpan hasil rekon (log). Baris "Sama" tidak disimpan detailnya. */
export async function saveRecon(clientId, { period, fileName }, result) {
  if (!auth.canClient(clientId)) throw new Error('Anda tidak meng-handle client ini');
  const details = result.baseline ? [] : result.rows.filter((r) => r.status !== 'same').slice(0, 5000).map(compact);
  return store.add('objectRecons', { clientId, period, fileName, summary: result.summary, details, appliedAt: '', byEmail: auth.currentUser()?.email || '' });
}

/**
 * Terapkan hasil rekon ke Latest Version: object baru & berubah mengikuti Excel;
 * removeMissing = hapus object yang tidak ada di Excel.
 */
export async function applyRecon(reconId, clientId, result, { removeMissing = false } = {}) {
  if (!auth.canClient(clientId)) throw new Error('Anda tidak meng-handle client ini');
  const now = new Date().toISOString();
  const rows = result.rows
    .filter((r) => ['new', 'tracked', 'untracked'].includes(r.status))
    .map((r) => ({
      ...(r.cur || { id: store.uid(), clientId, createdAt: now }),
      library: r.library, name: r.name, type: r.type, attribute: r.attribute, description: r.description,
      createdDate: r.createdDate, createdTime: r.createdTime, sourceDate: r.sourceDate, sourceTime: r.sourceTime, createdBy: r.createdBy,
      projectId: r.ticket?.projectId || r.cur?.projectId || '', origin: 'recon', reconAt: now, updatedAt: now,
    }));
  if (rows.length) await store.bulkAdd('objects', rows);
  const gone = removeMissing ? result.rows.filter((r) => r.status === 'missing').map((r) => r.cur.id) : [];
  if (gone.length) await store.bulkRemove('objects', gone);
  await store.update('objectRecons', reconId, { appliedAt: now, summary: { ...result.summary, removed: gone.length } });
  return { updated: rows.length, removed: gone.length };
}

/* ---------- Export ---------- */

const ticketLabel = (id) => {
  const p = id ? projects.get(id) : null;
  return p ? p.jiraNo || p.code : '';
};
export { ticketLabel };

export async function exportLatest(clientId, rows, clientName) {
  const wb = await excel.workbook();
  excel.addSheet(wb, 'Latest Version', rows.map((o) => ({
    Library: o.library, 'Nama Object': o.name, 'Object Type': o.type, 'Object Attribute': o.attribute, 'Text Description': o.description,
    'Creation Date': fmtDate(o.createdDate), 'Creation Time': o.createdTime, 'Source Date': fmtDate(o.sourceDate), 'Source Time': o.sourceTime,
    'Created by User': o.createdBy, 'Tiket terakhir': ticketLabel(o.projectId), Sumber: o.origin === 'ticket' ? 'Tiket' : 'Rekon',
  })), { title: [`Latest Version Object — ${clientName}`] });
  excel.download(wb, `Latest-Version-Object-${clientName.replace(/\W+/g, '-')}.xlsx`);
}

export async function exportChanges(rows, title, file) {
  const wb = await excel.workbook();
  excel.addSheet(wb, 'Object', rows.map((c, i) => ({
    'No.': i + 1, Tiket: ticketLabel(c.projectId), Program: c.name, Type: c.type, Library: c.library,
    'Creation Date': fmtDate(c.createdDate), 'Creation Time': c.createdTime, 'Source Date': fmtDate(c.sourceDate), 'Source Time': c.sourceTime,
    'Previous Source Date': fmtDate(c.prevSourceDate), 'Previous Source Time': c.prevSourceTime, 'New / Modification': c.changeType, 'Object Description': c.description,
    Status: c.appliedAt ? 'Diterapkan' : 'Pending', 'Input oleh': c.byEmail, 'Waktu input': c.createdAt ? new Date(c.createdAt) : '',
  })), { title: [title] });
  excel.download(wb, file);
}

export async function exportRecon(rows, title, file) {
  const wb = await excel.workbook();
  excel.addSheet(wb, 'Hasil Rekon', rows.map((r) => ({
    Hasil: reconStatusOf(r.status).label, Library: r.library, 'Nama Object': r.name, 'Object Type': r.type, 'Object Attribute': r.attribute, 'Text Description': r.description,
    'Excel: Creation': fmtStamp(r.createdDate, r.createdTime), 'Excel: Source': fmtStamp(r.sourceDate, r.sourceTime), 'Created by User': r.createdBy,
    'Latest: Creation': r.cur ? fmtStamp(r.cur.createdDate, r.cur.createdTime) : '', 'Latest: Source': r.cur ? fmtStamp(r.cur.sourceDate, r.cur.sourceTime) : '',
    Tiket: ticketLabel(r.ticket?.projectId),
  })), { title: [title] });
  excel.download(wb, file);
}
