/**
 * Hold Service — menahan (hold) timeline project lalu melanjutkannya.
 *
 *  p.holds = [ { id, from, to, days, reason, prevStatus, shifted, byEmail, createdAt, resumedBy } ]
 *  Hold aktif = catatan tanpa "to". Selama hold:
 *   - activity project tidak dihitung di workload & tidak dianggap terlambat
 *   - project tidak masuk saran Need Attention "Potensi delay"
 *  Saat dilanjutkan, rencana step yang belum selesai & target project (opsional) digeser
 *  sebanyak hari kerja selama hold. Activity SLA (PRL) tetap mengikuti batas SLA (tidak digeser).
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as master from './master.service.js';
import * as projects from './project.service.js';
import * as db from './database.service.js';
import { isHeld } from './activity.service.js';
import { today, addDays, workDays, parseDate, dateLabel } from './format.service.js';

export { isHeld };
export const HOLD_STATUS = 'Hold';

export const holds = (p) => (Array.isArray(p?.holds) ? p.holds.filter(Boolean) : []);
export const activeHold = (p) => holds(p).find((h) => !h.to) || null;

/** Lama hold (hari kerja) dari tanggal mulai s/d sehari sebelum dilanjutkan. */
export const holdDays = (from, to = today()) => (from && to > from ? workDays(from, addDays(to, -1)) : 0);

/** Geser tanggal n hari kerja ke depan (Sabtu/Minggu dilewati). */
export function shiftWorkdays(iso, n) {
  if (!iso || !n) return iso;
  let d = iso;
  for (let left = n; left > 0; ) {
    d = addDays(d, 1);
    if (![0, 6].includes(parseDate(d).getDay())) left--;
  }
  return d;
}

function ensureMigrated() {
  if (db.missingColumns.has('projects.holds')) throw new Error('Database perlu diperbarui: jalankan service/database/021_project_hold.sql di Supabase (SQL Editor)');
}

/** Pastikan status "Hold" ada di master status. */
async function ensureStatus() {
  if (master.statuses().some((s) => s.name.toLowerCase() === HOLD_STATUS.toLowerCase())) return;
  await master.save('pm.statuses', [...master.statuses(), { name: HOLD_STATUS, tone: 'amber', closed: false }]);
}

/** Hold project mulai tanggal `from`. */
export async function hold(id, { from = today(), reason = '' } = {}) {
  const p = projects.get(id);
  if (!p) throw new Error('Project tidak ditemukan');
  if (activeHold(p)) throw new Error('Project sudah dalam status hold');
  if (master.isClosed(p.status)) throw new Error(`Project sudah ${p.status}, tidak bisa di-hold`);
  await ensureStatus();
  const rec = { id: store.uid(), from, to: '', days: 0, reason: String(reason || '').trim(), prevStatus: p.status, shifted: false, byEmail: auth.currentUser()?.email || '', createdAt: new Date().toISOString() };
  await store.update('projects', id, { holds: [...holds(p), rec] });
  if (db.missingColumns.has('projects.holds')) {
    store.patchMemory?.('projects', id, { holds: holds(p) });
    ensureMigrated();
  }
  await projects.save(id, { ...projects.get(id), status: HOLD_STATUS }, `⏸ Hold mulai ${dateLabel(from)}${rec.reason ? ' — ' + rec.reason : ''}`);
  return rec;
}

/** Lanjutkan project. shift = geser rencana step yang belum selesai & target project. */
export async function resume(id, { to = today(), shift = true, status = '' } = {}) {
  const p = projects.get(id);
  const h = activeHold(p);
  if (!h) throw new Error('Project tidak sedang di-hold');
  if (to < h.from) throw new Error(`Tanggal lanjut tidak boleh sebelum mulai hold (${dateLabel(h.from)})`);
  const days = holdDays(h.from, to);
  let moved = 0;
  if (shift && days) {
    for (const a of store.filter('activities', (x) => x.projectId === id && x.status !== 'done' && !String(x.id).startsWith('sla-'))) {
      const patch = {};
      // step yang belum mulai sebelum hold → mulai ikut digeser; yang sedang berjalan → hanya selesai yang digeser
      if (a.planStart && a.planStart >= h.from) patch.planStart = shiftWorkdays(a.planStart, days);
      if (a.planEnd && a.planEnd >= h.from) patch.planEnd = shiftWorkdays(a.planEnd, days);
      if (Object.keys(patch).length) {
        await store.update('activities', a.id, patch);
        moved++;
      }
    }
  }
  const list = holds(p).map((x) => (x.id === h.id ? { ...x, to, days, shifted: Boolean(shift && days), moved, resumedBy: auth.currentUser()?.email || '' } : x));
  await store.update('projects', id, { holds: list });
  const fresh = projects.get(id);
  const patch = { ...fresh };
  const back = status || (h.prevStatus && h.prevStatus !== HOLD_STATUS ? h.prevStatus : master.statusNames().find((s) => !master.isClosed(s) && s !== HOLD_STATUS) || fresh.status);
  if (fresh.status === HOLD_STATUS || status) patch.status = back;
  if (shift && days && fresh.target && fresh.target >= h.from) patch.target = shiftWorkdays(fresh.target, days);
  await projects.save(id, patch, `▶️ Dilanjutkan ${dateLabel(to)} setelah hold ${days} hari kerja${shift && days ? ` · timeline digeser ${days} hari kerja (${moved} step)` : ''}`);
  return { days, moved };
}

/** Hapus catatan hold (koreksi salah input). Tidak mengembalikan pergeseran timeline. */
export async function removeHold(id, holdId) {
  const p = projects.get(id);
  await store.update('projects', id, { holds: holds(p).filter((h) => h.id !== holdId) });
}
