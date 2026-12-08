/**
 * Client Service — master client, harga per mandays, free mandays, waived,
 * dan perhitungan monitoring pemakaian per client.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as master from './master.service.js';
import * as periodSvc from './period.service.js';
import { today, addDays, inRange } from './format.service.js';

/** Client yang boleh dilihat user ini, urut nama. */
export function list({ includeInactive = true } = {}) {
  const allowed = new Set(auth.allowedClientIds());
  return store
    .filter('clients', (c) => allowed.has(c.id) && (includeInactive || c.active !== false))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const get = (id) => store.get('clients', id);
export const nameOf = (id) => get(id)?.name || '-';

/** Daftar PIC Bank: buang baris kosong & nama ganda. */
function cleanPics(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .map((x) => ({ name: String(x.name || '').trim(), position: String(x.position || '').trim(), email: String(x.email || '').trim(), phone: String(x.phone || '').trim() }))
    .filter((x) => x.name && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase()));
}

/** PIC Bank client (daftar), termasuk PIC lama bila daftar masih kosong. */
export function pics(clientId) {
  const c = get(clientId);
  if (!c) return [];
  if (Array.isArray(c.picList) && c.picList.length) return c.picList;
  return c.pic ? [{ name: c.pic, position: '', email: '', phone: '' }] : [];
}

function clean(input) {
  return {
    code: String(input.code || '').trim().toUpperCase(),
    name: String(input.name || '').trim(),
    freeMandays: Number(input.freeMandays) || 0,
    contractDate: input.contractDate || '',
    contractEnd: input.contractEnd || '',
    maintenancePrice: Number(input.maintenancePrice) || 0,
    maintenanceTcv: Number(input.maintenanceTcv) || 0,
    pmStart: input.pmStart || '',
    pmEnd: input.pmEnd || '',
    pmFrequency: input.pmFrequency || '',
    pricePerMandays: Number(input.pricePerMandays) || 0,
    picList: cleanPics(input.picList),
    pic: cleanPics(input.picList)[0]?.name || String(input.pic || '').trim(),
    notes: String(input.notes || '').trim(),
    logo: /^data:image\/(png|jpeg|webp);base64,/.test(input.logo || '') ? input.logo : '',
    active: input.active !== false,
  };
}

export async function save(id, input) {
  const data = clean(input);
  if (!data.code || !data.name) throw new Error('Client ID & Nama Client wajib diisi');
  if (data.contractDate && data.contractEnd && data.contractEnd < data.contractDate) throw new Error('Akhir kontrak tidak boleh sebelum tanggal kontrak');
  const dup = store.find('clients', (c) => c.code === data.code && c.id !== id);
  if (dup) throw new Error(`Client ID ${data.code} sudah dipakai ${dup.name}`);
  // PID kontrak maintenance disimpan di periode berjalan
  const pid = 'maintenancePid' in input ? { pid: String(input.maintenancePid || '').trim() } : {};
  if (id) {
    const synced = periodSvc.syncCurrent(get(id), { ...data, ...pid });
    if (synced) data.periods = synced;
    else if (pid.pid) data.periods = periodSvc.periods({ ...get(id), ...data }).map(({ derived, ...p }) => ({ ...p, ...pid }));
  } else if (pid.pid) {
    data.periods = periodSvc.periods({ ...data, id: Date.now().toString(36) }).map(({ derived, ...p }) => ({ ...p, ...pid }));
  }
  return id ? store.update('clients', id, data) : store.add('clients', data);
}

export async function remove(id) {
  if (store.find('projects', (p) => p.clientId === id)) throw new Error('Client masih punya project. Nonaktifkan saja.');
  return store.remove('clients', id);
}

export function updatePricing(id, patch) {
  const synced = periodSvc.syncCurrent(get(id), patch);
  return store.update('clients', id, synced ? { ...patch, periods: synced } : patch);
}

/**
 * Periode berjalan untuk hitung mandays (free mandays, mandays berbayar, revenue):
 * periode maintenance yang aktif hari ini (riwayat periode di Detail Client).
 */
export function period(client) {
  const list = periodSvc.periods(client);
  const cur = periodSvc.current(client);
  const no = list.findIndex((p) => p.id === cur.id) + 1;
  return { from: cur.start, to: cur.end, graceEnd: cur.graceEnd, source: list.length > 1 ? `Periode ${no}` : 'Periode kontrak', period: cur };
}

/**
 * Ringkasan monitoring satu client.
 * Mandays langsung terpotong sejak tiket dicatat (tanggal tiket di dalam periode kontrak),
 * tanpa menunggu project selesai. Tiket berstatus Cancel/Canceled tidak dihitung.
 */
export function monitoring(client) {
  const range = period(client);
  const projects = store.filter('projects', (p) => p.clientId === client.id);
  const isCancel = (p) => /cancel/i.test(p.status || '');
  const active = projects.filter((p) => !isCancel(p));
  const inPeriod = active.filter((p) => inRange(p.date || p.createdAt?.slice(0, 10), range));
  const sum = (rows, f) => rows.reduce((s, p) => s + (Number(p[f]) || 0), 0);
  // free mandays: alokasi per periode (sisa periode lama dipakai dulu selama masa grace)
  const alloc = periodSvc.allocation(client);
  const use = periodSvc.usage(client, range.period, alloc);
  const free = use.items.map((x) => ({ ...x.project, allocated: x.md, over: x.over }));
  const waived = inPeriod.filter((p) => p.costType === 'Waived');
  const billable = inPeriod.filter((p) => p.costType === 'Cost');
  const freeUsed = use.used;
  const quota = use.quota;
  const t = today();
  return {
    range,
    totalProjects: projects.length,
    openProjects: projects.filter((p) => !master.isClosed(p.status)).length,
    overdue: projects.filter((p) => !master.isClosed(p.status) && p.target && p.target < t).length,
    // selesai (bukan cancel) tapi belum ada tanggal BAST / BAST belum signed
    bastPending: projects.filter((p) => master.isClosed(p.status) && !isCancel(p) && !p.bastDate && !/signed/i.test(p.bast || '')).length,
    freeQuota: quota,
    freeUsed,
    freeRemaining: quota - freeUsed,
    freePct: quota ? (freeUsed / quota) * 100 : freeUsed ? 100 : 0,
    freeProjects: free,
    grace: periodSvc.graceBalances(client, alloc), // sisa free mandays periode lama yang masih bisa dipakai
    waivedMandays: sum(waived, 'mandays'),
    waivedProjects: waived,
    billableMandays: sum(billable, 'mandays'),
    tcv: sum(inPeriod, 'priceTcv'),
    revenue: sum(inPeriod, 'revenue'),
    grossProfit: sum(inPeriod, 'grossProfit'),
    projectsInPeriod: inPeriod,
  };
}

/** Logo client (gambar kecil) atau inisial bila belum ada logo. */
export function logoHtml(c, size = 28) {
  if (!c) return '';
  const st = `width:${size}px;height:${size}px`;
  return c.logo
    ? `<img class="client-logo" src="${c.logo}" alt="" style="${st}" />`
    : `<span class="client-logo client-logo--empty" style="${st};font-size:${Math.round(size * 0.4)}px" aria-hidden="true">${String(c.code || c.name || '?').slice(0, 3)}</span>`;
}

/**
 * File gambar → data URL PNG maks `max` px (rasio tetap, transparansi tetap).
 * Dipakai saat upload logo supaya data kecil.
 */
export function resizeLogo(file, max = 256) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) return reject(new Error('Pilih file gambar (PNG, JPG, SVG, WEBP)'));
    if (file.size > 5 * 1024 * 1024) return reject(new Error('Ukuran gambar maksimal 5 MB'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w0 = img.naturalWidth || max;
      const h0 = img.naturalHeight || max;
      const k = Math.min(1, max / Math.max(w0, h0));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w0 * k));
      cv.height = Math.max(1, Math.round(h0 * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gambar tidak bisa dibaca'));
    };
    img.src = url;
  });
}
