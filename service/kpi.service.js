/**
 * KPI Service — penilaian KPI antar rekan, per client, per semester.
 *
 *  - Rekan = member aktif (bukan admin) yang sama-sama meng-handle client itu. PM ikut menilai & dinilai.
 *  - Menu hanya untuk admin & user yang dicentang "Menu KPI" (pm_members.kpi_menu).
 *  - Penilaian bisa diubah selama periode dibuka; saat ditutup, admin menulis hasil rata-rata
 *    (kpiResults) yang bisa dilihat oleh yang dinilai, tanpa nama penilai.
 *  - Dibatasi juga di database / RLS (migrasi 027).
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as db from './database.service.js';
import { today } from './format.service.js';

export const SETTING = 'kpi';

export const DEFAULT_CRITERIA = [
  { key: 'quality', label: 'Kualitas hasil kerja', desc: 'Hasil minim revisi dan bug', weight: 25 },
  { key: 'time', label: 'Ketepatan waktu', desc: 'Target activity terpenuhi', weight: 25 },
  { key: 'comm', label: 'Komunikasi & koordinasi', desc: 'Update jelas ke tim dan bank', weight: 20 },
  { key: 'team', label: 'Kerja sama tim', desc: 'Membantu saat rekan kesulitan', weight: 15 },
  { key: 'init', label: 'Inisiatif & tanggung jawab', desc: 'Menyelesaikan tanpa harus diingatkan', weight: 15 },
];

export const available = () => store.mode() === 'local' || !db.missingTables.has('pm_kpi_reviews');

/* ---------- Periode semester ---------- */

/** '2026-S2' untuk tanggal ISO. */
export const periodOf = (iso = today()) => `${iso.slice(0, 4)}-S${Number(iso.slice(5, 7)) <= 6 ? 1 : 2}`;
export function periodLabel(p) {
  const [y, s] = String(p || '').split('-S');
  return y && s ? `Semester ${s} ${y}` : p || '-';
}
export function periodRange(p) {
  const [y, s] = String(p).split('-S');
  return s === '1' ? [`${y}-01-01`, `${y}-06-30`] : [`${y}-07-01`, `${y}-12-31`];
}
/** Periode sekarang & beberapa sebelumnya/sesudahnya (untuk pilihan admin). */
export function periodChoices(n = 4) {
  const out = [];
  let [y, s] = periodOf().split('-S').map(Number);
  s += 1;
  if (s > 2) ((s = 1), (y += 1));
  for (let i = 0; i < n + 1; i++) {
    out.push(`${y}-S${s}`);
    s -= 1;
    if (s < 1) ((s = 2), (y -= 1));
  }
  return out;
}

/* ---------- Pengaturan ---------- */

export function config() {
  const c = store.setting(SETTING, null) || {};
  return {
    period: c.period || periodOf(),
    open: Boolean(c.open),
    closed: Array.isArray(c.closed) ? c.closed : [],
    criteria: Array.isArray(c.criteria) && c.criteria.length ? c.criteria : DEFAULT_CRITERIA,
  };
}
export const saveConfig = (patch) => store.saveSetting(SETTING, { ...config(), ...patch });

export const isOpen = (p = config().period) => config().open && config().period === p;
export const isClosed = (p) => config().closed.includes(p);

/* ---------- Akses menu ---------- */

/** Menu KPI tampil? Admin selalu; selain itu hanya user yang dicentang admin. */
export function canUseMenu() {
  if (auth.isAdmin()) return true;
  const me = auth.currentMember();
  return Boolean(me && me.active !== false && me.kpiMenu);
}

/** Bisa menilai / dinilai: user aktif selain admin. */
export const eligible = (m) => Boolean(m) && m.active !== false && m.role !== 'admin';
const peopleOf = (clientId) => store.filter('members', (m) => eligible(m) && (m.clientIds || []).includes(clientId)).sort((a, b) => a.name.localeCompare(b.name));

/** Rekan yang dinilai `me`, dikelompokkan per client: [{ client, peers: [member] }] */
export function peerGroups(me = auth.currentMember()) {
  if (!eligible(me)) return [];
  return (me.clientIds || [])
    .map((cid) => store.get('clients', cid))
    .filter(Boolean)
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
    .map((client) => ({ client, peers: peopleOf(client.id).filter((m) => m.id !== me.id) }))
    .filter((g) => g.peers.length);
}

/* ---------- Penilaian ---------- */

const reviewId = (p, c, r, e) => `kr_${p}_${c}_${r}_${e}`;
export const reviewOf = (period, clientId, reviewerId, revieweeId) => store.get('kpiReviews', reviewId(period, clientId, reviewerId, revieweeId));
export const reviewsIn = (period, clientId) => store.filter('kpiReviews', (r) => r.period === period && (!clientId || r.clientId === clientId));

/** Nilai berbobot (1–5) dari { kriteria: nilai }. Kriteria kosong tidak dihitung. */
export function weighted(scores, criteria = config().criteria) {
  let sum = 0;
  let w = 0;
  criteria.forEach((c) => {
    const v = Number(scores?.[c.key]);
    if (!v) return;
    const wt = Number(c.weight) || 1;
    sum += v * wt;
    w += wt;
  });
  return w ? sum / w : 0;
}

/** Progres penilai: { done, total } untuk periode. */
export function myProgress(period = config().period, me = auth.currentMember()) {
  const pairs = peerGroups(me).flatMap((g) => g.peers.map((p) => [g.client.id, p.id]));
  return { total: pairs.length, done: pairs.filter(([c, p]) => reviewOf(period, c, me.id, p)).length };
}

/** Jumlah rekan yang belum dinilai (untuk pop-up reminder). 0 bila menu tidak aktif / periode tutup. */
export function pendingCount() {
  const me = auth.currentMember();
  if (!me || !me.kpiMenu || !eligible(me) || !config().open) return 0;
  const p = myProgress(config().period, me);
  return p.total - p.done;
}

export async function saveReview({ clientId, revieweeId, scores, note = '' }) {
  const me = auth.currentMember();
  const { period } = config();
  if (!available()) throw new Error('Tabel KPI belum ada. Admin perlu menjalankan migrasi 027 (Pengaturan → Data, Backup & Database → Database).');
  if (!me || auth.viewAsMember()) throw new Error('Penilaian hanya bisa diisi dari akun sendiri');
  if (!isOpen(period)) throw new Error('Periode penilaian sedang ditutup');
  if (!peerGroups(me).some((g) => g.client.id === clientId && g.peers.some((p) => p.id === revieweeId))) throw new Error('Rekan ini tidak meng-handle client yang sama');
  const crit = config().criteria;
  const clean = Object.fromEntries(crit.map((c) => [c.key, Math.min(5, Math.max(0, Math.round(Number(scores?.[c.key]) || 0)))]).filter(([, v]) => v));
  if (Object.keys(clean).length < crit.length) throw new Error('Isi bintang untuk semua kriteria');
  const id = reviewId(period, clientId, me.id, revieweeId);
  const data = { scores: clean, note: String(note || '').trim().slice(0, 1000) };
  return store.get('kpiReviews', id) ? store.update('kpiReviews', id, data) : store.add('kpiReviews', { id, period, clientId, reviewerId: me.id, revieweeId, ...data });
}

/* ---------- Rekap (admin) ---------- */

/**
 * Rekap satu client: per member → rata-rata per kriteria, nilai berbobot, penilai masuk/seharusnya.
 * Penilai yang seharusnya = rekan satu client yang menu KPI-nya aktif.
 */
export function recap(period, clientId) {
  const crit = config().criteria;
  const people = peopleOf(clientId);
  const reviews = reviewsIn(period, clientId);
  return people
    .map((m) => {
      const rs = reviews.filter((r) => r.revieweeId === m.id);
      const avg = Object.fromEntries(crit.map((c) => {
        const vals = rs.map((r) => Number(r.scores?.[c.key])).filter(Boolean);
        return [c.key, vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0];
      }));
      const expected = people.filter((p) => p.id !== m.id && p.kpiMenu).length;
      return { member: m, reviews: rs, avg, score: weighted(avg, crit), got: rs.length, expected };
    })
    .sort((a, b) => b.score - a.score || a.member.name.localeCompare(b.member.name));
}

/** Penilai yang belum selesai di client itu: [{ member, missing }] */
export function laggards(period, clientId) {
  const people = peopleOf(clientId);
  return people
    .filter((m) => m.kpiMenu)
    .map((m) => ({ member: m, missing: people.filter((p) => p.id !== m.id && !reviewOf(period, clientId, m.id, p.id)).length }))
    .filter((x) => x.missing);
}

/** Admin: buka periode (otomatis membuka ulang periode yang pernah ditutup). */
export async function openPeriod(period) {
  const c = config();
  const old = store.filter('kpiResults', (r) => r.period === period).map((r) => r.id);
  if (old.length) await store.bulkRemove('kpiResults', old);
  return saveConfig({ period, open: true, closed: c.closed.filter((p) => p !== period) });
}

/** Admin: tutup periode → simpan hasil per member per client (dilihat oleh yang dinilai). */
export async function closePeriod() {
  const c = config();
  const period = c.period;
  const rows = store
    .all('clients')
    .flatMap((cl) => recap(period, cl.id).filter((x) => x.got).map((x) => ({
      id: `kres_${period}_${cl.id}_${x.member.id}`,
      period,
      clientId: cl.id,
      memberId: x.member.id,
      score: Math.round(x.score * 100) / 100,
      scores: Object.fromEntries(Object.entries(x.avg).map(([k, v]) => [k, Math.round(v * 100) / 100])),
      reviewers: x.got,
    })));
  if (rows.length) await store.bulkAdd('kpiResults', rows);
  await saveConfig({ open: false, closed: [...new Set([...c.closed, period])] });
  return rows.length;
}

/** Hasil saya (periode yang sudah ditutup), terbaru dulu. */
export function myResults(me = auth.currentMember()) {
  if (!me) return [];
  return store.filter('kpiResults', (r) => r.memberId === me.id).sort((a, b) => b.period.localeCompare(a.period) || String(a.clientId).localeCompare(String(b.clientId)));
}

/* ---------- Data pendukung ---------- */

/** Activity rekan di client itu selama periode: selesai, tepat waktu, project bersama dengan penilai. */
export function support(memberId, clientId, period, reviewerId = '') {
  const [from, to] = periodRange(period);
  const projOf = (a) => store.get('projects', a.projectId);
  const inClient = (a) => (a.clientId || projOf(a)?.clientId) === clientId;
  const inRange = (a) => (a.planEnd || a.actualEnd || '') >= from && (a.planStart || a.planEnd || '') <= to;
  const acts = store.filter('activities', (a) => a.memberId === memberId && inClient(a) && inRange(a));
  const done = acts.filter((a) => a.status === 'done');
  const onTime = done.filter((a) => !a.planEnd || !a.actualEnd || a.actualEnd <= a.planEnd).length;
  const projects = new Set(acts.map((a) => a.projectId).filter(Boolean));
  let shared = 0;
  if (reviewerId) {
    const mine = new Set(store.filter('activities', (a) => a.memberId === reviewerId && inClient(a) && inRange(a)).map((a) => a.projectId).filter(Boolean));
    shared = [...projects].filter((p) => mine.has(p)).length;
  }
  return { total: acts.length, done: done.length, onTimePct: done.length ? Math.round((onTime / done.length) * 100) : null, projects: projects.size, shared };
}
