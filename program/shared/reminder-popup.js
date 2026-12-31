/**
 * Pop-up "Reminder hari ini" (reminder di aplikasi, pengganti email).
 */
import * as inapp from '../../service/inapp-reminder.service.js';
import * as store from '../../service/store.service.js';
import * as activities from '../../service/activity.service.js';
import * as todos from '../../service/todo.service.js';
import * as kpi from '../../service/kpi.service.js';
import * as reminder from '../../service/reminder.service.js';
import { esc, openModal, toast } from '../../service/ui.service.js';
import { dateLabel, number } from '../../service/format.service.js';

function list(title, tone, items) {
  if (!items.length) return '';
  return `
    <div class="rem-list">
      <div class="rem-list__head tone-${tone}">${title} <b>${items.length}</b></div>
      <ul>${items
        .map((a) => {
          const p = store.get('projects', a.projectId);
          return `<li><span>${esc(a.title)}</span><small class="muted">${esc(p?.jiraNo || p?.code || activities.scopeCode(a))}${p?.title ? ' · ' + esc(p.title) : ''} · target ${dateLabel(a.planEnd)} · ${a.progress || 0}%</small></li>`;
        })
        .join('')}</ul>
    </div>`;
}

/** Buka pop-up. onChange dipanggil setelah ditandai dibaca (untuk memperbarui badge). */
export function openReminderPopup({ onChange } = {}) {
  const r = inapp.mine();
  if (!r) return toast('Akun Anda belum terdaftar sebagai user — hubungi admin', 'error');
  inapp.markShown();
  const read = inapp.readToday();
  const modal = openModal({
    title: `🔔 Reminder hari ini — ${dateLabel(r.date)}`,
    body: `
      ${r.ownLeave ? `<p class="small text-amber">🌴 Anda tercatat ${esc(r.ownLeave.type.toLowerCase())} hari ini.</p>` : ''}<p>Halo <b>${esc(r.member.name)}</b> 👋
        ${!r.today.length && !r.overdue.length && !r.progress.length ? 'Tidak ada target maupun activity terlambat hari ini. 🎉' : `Target hari ini <b>${r.today.length}</b> activity${r.hours ? ` (± ${number(r.hours)} jam)` : ''}, terlambat <b class="${r.overdue.length ? 'text-red' : ''}">${r.overdue.length}</b>.`}</p>
      ${list('🎯 Target hari ini', 'blue', r.today)}
      ${list('⏰ Terlambat', 'red', r.overdue)}
      ${list('🔄 Sedang dikerjakan', 'amber', r.progress)}
      ${(() => {
        const nw = inapp.newTodos();
        return nw.length ? `<div class="rem-list"><div class="rem-list__head tone-amber">✋ To-do baru dari rekan <b>${nw.length}</b></div><ul>${nw.map((t) => `<li><span>${esc(t.title)}</span><small class="muted">dari ${esc(store.get('members', t.memberId)?.name || '-')}${t.dueDate ? ` · ${dateLabel(t.dueDate)}` : ''}</small></li>`).join('')}</ul></div>` : '';
      })()}
      ${(() => {
        const td = todos.overdue().concat(todos.dueOn(r.date));
        return td.length ? `<div class="rem-list"><div class="rem-list__head tone-purple">☑️ To-do saya <b>${td.length}</b></div><ul>${td.map((t) => `<li><span>${esc(t.title)}</span><small class="muted">${t.dueDate < r.date ? `<span class="text-red">terlambat · ${dateLabel(t.dueDate)}</span>` : 'hari ini'}</small></li>`).join('')}</ul></div>` : '';
      })()}
      ${(() => {
        const n = kpi.available() ? kpi.pendingCount() : 0;
        return n ? `<div class="rem-list"><div class="rem-list__head tone-amber">⭐ Penilaian KPI ${esc(kpi.periodLabel(kpi.config().period))} <b>${n}</b></div><ul><li><span>Ada ${n} rekan yang belum Anda nilai.</span><a class="small" href="#/kpi" data-go-kpi>Nilai sekarang →</a></li></ul></div>` : '';
      })()}
      ${r.leaves?.length ? `<div class="rem-list"><div class="rem-list__head tone-teal">🌴 Rekan terkait cuti (7 hari ke depan) <b>${r.leaves.length}</b></div><ul>${r.leaves.map((l) => `<li><span>${esc(reminder.leaveLine(l))}</span>${l.note ? `<small class="muted">${esc(l.note)}</small>` : ''}</li>`).join('')}</ul></div>` : ''}
      <p class="muted small">Mohon update progress & realisasi activity hari ini.</p>
      <div class="form-actions">
        <a class="btn btn--ghost mr-auto" href="#/activity?view=kanban" data-go>Buka Activity</a>
        <button class="btn btn--primary" data-read>${read ? 'Tutup' : '✓ Sudah dibaca'}</button>
      </div>`,
  });
  const fresh = inapp.newTodos();
  const done = async () => {
    modal.close();
    if (fresh.length) await todos.markSeen(fresh).catch((err) => console.warn('Gagal menandai to-do dilihat', err));
    if (!read) {
      try {
        await inapp.markRead();
      } catch (err) {
        console.warn('Gagal mencatat reminder dibaca', err);
      }
    }
    onChange?.();
  };
  modal.el.querySelector('[data-read]').onclick = done;
  modal.el.querySelector('[data-go]').onclick = done;
  modal.el.querySelector('[data-go-kpi]')?.addEventListener('click', done);
}
