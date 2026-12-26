/**
 * Mandays Service — rincian mandays per project + riwayat revisi / nego.
 *
 *  Komponen mandays (tetap):
 *    Design & Development · SIT · UAT · Documentation · Live
 *  Total semua komponen = Mandays project (dipakai Price TCV, Revenue & Gross Profit).
 *
 *  Setiap penawaran / revisi nego disimpan sebagai satu revisi di
 *  pm_projects.mandays_detail = { revisions: [{ id, label, date, md: {dev, sit, uat, doc, live}, total, note, byEmail, createdAt }] }
 *  Revisi terakhir = mandays yang berlaku.
 *
 *  Timeline SDLC (CR): durasi step Development, SIT & UAT diambil dari mandays
 *  (1 mandays = 1 hari kerja, dibulatkan ke atas).
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import { today } from './format.service.js';

export const PARTS = [
  { key: 'dev', label: 'Design & Development', timeline: true, match: /develop|design/i },
  { key: 'sit', label: 'SIT', timeline: true, match: /\bsit\b/i },
  { key: 'uat', label: 'UAT', timeline: true, match: /\buat\b/i },
  { key: 'doc', label: 'Documentation', timeline: false },
  { key: 'live', label: 'Live', timeline: false },
];

const num = (v) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
export const totalOf = (md = {}) => num(PARTS.reduce((s, x) => s + num(md[x.key]), 0));

/** Semua revisi project (lama → baru). */
export const revisions = (p) => (Array.isArray(p?.mandaysDetail?.revisions) ? p.mandaysDetail.revisions : []);
/** Revisi yang berlaku (terakhir), null bila belum dirinci. */
export const current = (p) => revisions(p).slice(-1)[0] || null;

/** Durasi (hari kerja) dari mandays komponen. */
export const daysFromMandays = (v) => (num(v) > 0 ? Math.max(1, Math.ceil(num(v))) : 0);

/**
 * Durasi step timeline dari mandays: { [index step]: hari kerja } untuk step Development, SIT & UAT
 * (step pertama yang namanya cocok untuk tiap komponen).
 */
export function stepDays(p, steps) {
  const cur = current(p);
  const out = {};
  if (!cur) return out;
  PARTS.filter((x) => x.timeline).forEach((part) => {
    const days = daysFromMandays(cur.md?.[part.key]);
    if (!days) return;
    const i = steps.findIndex((s, idx) => !(idx in out) && part.match.test(s.name || ''));
    if (i >= 0) out[i] = days;
  });
  return out;
}

/** Label revisi berikutnya. */
export const nextLabel = (p) => (revisions(p).length ? `Revisi ${revisions(p).length}` : 'Penawaran awal');

/**
 * Tambah revisi mandays. Mandays project ikut diperbarui (dan TCV/Revenue/GP lewat saveProject).
 * saveProject(patch, note) disediakan pemanggil (project.service.save) agar history project tercatat.
 */
export async function addRevision(p, { label, date, md, note }, saveProject) {
  if (!auth.canFinance()) throw new Error('Mandays hanya bisa diubah Admin / PM');
  const clean = Object.fromEntries(PARTS.map((x) => [x.key, num(md?.[x.key])]));
  const total = totalOf(clean);
  if (!total) throw new Error('Isi minimal satu komponen mandays');
  const rev = {
    id: store.uid(),
    label: String(label || nextLabel(p)).trim(),
    date: date || today(),
    md: clean,
    total,
    note: String(note || '').trim(),
    byEmail: auth.currentUser()?.email || '',
    createdAt: new Date().toISOString(),
  };
  const detail = { ...(p.mandaysDetail || {}), revisions: [...revisions(p), rev] };
  await store.update('projects', p.id, { mandaysDetail: detail });
  await saveProject(total, `Mandays ${rev.label}: ${total} MD${rev.note ? ' — ' + rev.note : ''}`);
  return rev;
}

/** Hapus revisi (khusus admin / penulisnya); mandays project kembali ke revisi terakhir yang tersisa. */
export async function removeRevision(p, revId, saveProject) {
  const rev = revisions(p).find((r) => r.id === revId);
  if (!rev) return;
  if (!auth.canFinance()) throw new Error('Mandays hanya bisa diubah Admin / PM');
  if (!auth.isAdmin() && rev.byEmail !== auth.currentUser()?.email) throw new Error('Hanya admin / penginput revisi yang bisa menghapus');
  const list = revisions(p).filter((r) => r.id !== revId);
  await store.update('projects', p.id, { mandaysDetail: { ...(p.mandaysDetail || {}), revisions: list } });
  const last = list.slice(-1)[0];
  if (last) await saveProject(last.total, `Revisi mandays "${rev.label}" dihapus → ${last.label}: ${last.total} MD`);
}
