/**
 * Period Service — riwayat periode maintenance per client.
 *
 *  Tiap periode: mulai–selesai, kuota free mandays, grace period (batas pemakaian sisa free
 *  mandays sebelum hangus), PID (Project ID kontrak maintenance), harga & TCV maintenance, catatan. Disimpan di pm_clients.periods;
 *  kolom kontrak client (contractDate, contractEnd, freeMandays, maintenance*) = periode berjalan.
 *
 *  Pemakaian free mandays dialokasikan per tiket (tanggal tiket, bukan menunggu selesai, Cancel
 *  tidak dihitung): tiket yang tanggalnya masuk beberapa periode (periode baru + grace periode lama)
 *  memakai sisa kuota periode TERLAMA dulu (yang akan hangus), lalu periode berikutnya.
 */
import * as store from './store.service.js';
import { today, addDays, addYears } from './format.service.js';

const yearOf = (d) => d.slice(0, 4);

/** Periode dari data kontrak lama (client belum punya riwayat periode). */
function legacy(c) {
  const y = yearOf(today());
  let start = c.contractDate || c.pmStart || `${y}-01-01`;
  let end = c.contractEnd || c.pmEnd || '';
  if (!end && c.contractDate) {
    // tahun kontrak berjalan
    while (addDays(addYears(start, 1), -1) < today()) start = addYears(start, 1);
  }
  if (!end) end = addDays(addYears(start, 1), -1);
  return { id: `per-${c.id}-1`, start, end, graceEnd: '', freeMandays: Number(c.freeMandays) || 0, maintenancePrice: Number(c.maintenancePrice) || 0, maintenanceTcv: Number(c.maintenanceTcv) || 0, pid: '', note: '', derived: true };
}

/** Semua periode client, urut tanggal mulai. */
export function periods(c) {
  if (!c) return [];
  const list = Array.isArray(c.periods) && c.periods.length ? c.periods : [legacy(c)];
  return list.map((p) => ({ graceEnd: '', note: '', pid: '', ...p, freeMandays: Number(p.freeMandays) || 0 })).sort((a, b) => a.start.localeCompare(b.start));
}

/** Batas akhir pemakaian free mandays periode (selesai + grace). */
export const usableUntil = (per) => (per.graceEnd && per.graceEnd > per.end ? per.graceEnd : per.end);

export function status(per, t = today()) {
  if (t < per.start) return { key: 'upcoming', label: 'Akan datang', tone: 'gray' };
  if (t <= per.end) return { key: 'active', label: 'Aktif', tone: 'green' };
  if (t <= usableUntil(per)) return { key: 'grace', label: 'Masa grace', tone: 'amber' };
  return { key: 'ended', label: 'Selesai', tone: 'gray' };
}

/** Periode berjalan: yang aktif hari ini → periode terakhir yang sudah mulai → periode pertama. */
export function current(c, t = today()) {
  const list = periods(c);
  return [...list].reverse().find((p) => p.start <= t && t <= p.end) || [...list].reverse().find((p) => p.start <= t) || list[0] || null;
}

const isCancel = (p) => /cancel/i.test(p.status || '');
const ticketDate = (p) => p.date || p.createdAt?.slice(0, 10) || '';

/**
 * Alokasi pemakaian free mandays ke periode.
 * Hasil: Map(periodId → { used, items: [{ project, md }] })  + key '__none' untuk tiket di luar semua periode.
 */
export function allocation(c) {
  const list = periods(c);
  const res = new Map(list.map((p) => [p.id, { used: 0, items: [] }]));
  res.set('__none', { used: 0, items: [] });
  const tickets = store
    .filter('projects', (p) => p.clientId === c.id && p.costType === 'Free Mandays' && !isCancel(p) && Number(p.mandays) > 0)
    .sort((a, b) => ticketDate(a).localeCompare(ticketDate(b)) || a.code.localeCompare(b.code));
  for (const t of tickets) {
    const d = ticketDate(t);
    const cands = list.filter((per) => per.start <= d && d <= usableUntil(per)); // terlama dulu
    let left = Number(t.mandays) || 0;
    for (const per of cands) {
      if (left <= 0) break;
      const r = res.get(per.id);
      const take = Math.min(Math.max(per.freeMandays - r.used, 0), left);
      if (take <= 0) continue;
      r.used += take;
      r.items.push({ project: t, md: take });
      left -= take;
    }
    if (left > 0) {
      // kuota habis → kelebihan dicatat di periode terbaru yang berlaku (atau di luar periode)
      const target = cands.length ? res.get(cands[cands.length - 1].id) : res.get('__none');
      target.used += left;
      target.items.push({ project: t, md: left, over: Boolean(cands.length) });
    }
  }
  return res;
}

/** Ringkasan pemakaian satu periode. */
export function usage(c, per, alloc = allocation(c)) {
  const a = alloc.get(per.id) || { used: 0, items: [] };
  const st = status(per);
  const remaining = per.freeMandays - a.used;
  return {
    period: per,
    status: st,
    quota: per.freeMandays,
    used: a.used,
    remaining,
    forfeited: st.key === 'ended' && remaining > 0 ? remaining : 0,
    pct: per.freeMandays ? (a.used / per.freeMandays) * 100 : a.used ? 100 : 0,
    items: a.items,
  };
}

/** Periode lama yang masih masa grace dan masih punya sisa kuota. */
export function graceBalances(c, alloc = allocation(c)) {
  return periods(c)
    .filter((per) => status(per).key === 'grace')
    .map((per) => usage(c, per, alloc))
    .filter((u) => u.remaining > 0);
}

/* ---------- Simpan ---------- */

const uid = () => 'per-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function clean(input) {
  const out = {
    start: input.start || '',
    end: input.end || '',
    graceEnd: input.graceEnd || '',
    freeMandays: Number(input.freeMandays) || 0,
    maintenancePrice: Number(input.maintenancePrice) || 0,
    maintenanceTcv: Number(input.maintenanceTcv) || 0,
    pid: String(input.pid || '').trim(),
    note: String(input.note || '').trim(),
  };
  if (!out.start || !out.end) throw new Error('Tanggal mulai & selesai periode wajib diisi');
  if (out.end < out.start) throw new Error('Tanggal selesai tidak boleh sebelum tanggal mulai');
  if (out.graceEnd && out.graceEnd < out.end) throw new Error('Akhir grace period tidak boleh sebelum periode selesai');
  return out;
}

/** Simpan daftar periode + cerminkan periode berjalan ke kolom kontrak client. */
async function persist(c, list) {
  const sorted = [...list].map(({ derived, ...p }) => p).sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start <= sorted[i - 1].end) throw new Error(`Periode ${sorted[i].start} tumpang tindih dengan periode sebelumnya (s/d ${sorted[i - 1].end})`);
  }
  const cur = current({ ...c, periods: sorted });
  const mirror = cur
    ? { contractDate: cur.start, contractEnd: cur.end, freeMandays: cur.freeMandays, maintenancePrice: cur.maintenancePrice, maintenanceTcv: cur.maintenanceTcv }
    : {};
  return store.update('clients', c.id, { periods: sorted, ...mirror });
}

export async function addPeriod(clientId, input) {
  const c = store.get('clients', clientId);
  return persist(c, [...periods(c), { id: uid(), ...clean(input) }]);
}

export async function updatePeriod(clientId, periodId, input) {
  const c = store.get('clients', clientId);
  return persist(c, periods(c).map((p) => (p.id === periodId ? { ...p, ...clean({ ...p, ...input }) } : p)));
}

export async function removePeriod(clientId, periodId) {
  const c = store.get('clients', clientId);
  const list = periods(c).filter((p) => p.id !== periodId);
  if (!list.length) throw new Error('Minimal harus ada satu periode');
  return persist(c, list);
}

/** Usulan periode baru setelah periode terakhir (lama sama, free mandays & harga sama). */
export function proposeNext(c) {
  const last = periods(c).slice(-1)[0];
  if (!last) return { start: today(), end: addDays(addYears(today(), 1), -1), freeMandays: 0, graceEnd: '' };
  const start = addDays(last.end, 1);
  const lenYears = Math.max(1, Math.round((new Date(last.end) - new Date(last.start)) / (365.25 * 86400000)));
  return { start, end: addDays(addYears(start, lenYears), -1), graceEnd: '', freeMandays: last.freeMandays, maintenancePrice: last.maintenancePrice, maintenanceTcv: 0, note: '' };
}

/** Saat kolom kontrak client diubah lewat form / tabel: perbarui periode berjalan juga. */
export function syncCurrent(c, patch) {
  if (!Array.isArray(c.periods) || !c.periods.length) return null;
  const cur = current(c);
  if (!cur) return null;
  return c.periods.map((p) =>
    p.id !== cur.id
      ? p
      : {
          ...p,
          ...('contractDate' in patch && patch.contractDate ? { start: patch.contractDate } : {}),
          ...('contractEnd' in patch && patch.contractEnd ? { end: patch.contractEnd } : {}),
          ...('freeMandays' in patch ? { freeMandays: Number(patch.freeMandays) || 0 } : {}),
          ...('maintenancePrice' in patch ? { maintenancePrice: Number(patch.maintenancePrice) || 0 } : {}),
          ...('maintenanceTcv' in patch ? { maintenanceTcv: Number(patch.maintenanceTcv) || 0 } : {}),
          ...('pid' in patch ? { pid: String(patch.pid || '').trim() } : {}),
        }
  );
}

/** PID (Project ID) kontrak maintenance periode berjalan. */
export const currentPid = (c) => current(c)?.pid || '';
