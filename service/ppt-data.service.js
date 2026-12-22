/**
 * PPT Data — daftar penanda ({{…}}) dan data laporan yang diisikan ke template PPT.
 */
import * as report from './report.service.js';
import * as projects from './project.service.js';
import * as clients from './client.service.js';
import * as master from './master.service.js';
import * as sla from './sla.service.js';
import { submitOf } from './activity-report.service.js';
import * as attention from './attention.service.js';
import { today, dateLabel, dateTimeLabel, inRange, rupiah, number } from './format.service.js';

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
export const sortJira = (list) => [...list].sort(byJiraDesc).map((x, i) => ('no' in x ? { ...x, no: i + 1 } : x));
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
export const num = (v) => (Number(v) ? number(v) : '0');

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
