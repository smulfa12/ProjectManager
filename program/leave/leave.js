/**
 * Menu — Cuti Tim
 * Jadwal cuti / izin / sakit / dinas member: siapa yang sedang & akan cuti, backup PIC,
 * dan activity yang terdampak. Tim terkait mendapat notifikasi di aplikasi.
 */
import * as leaves from '../../service/leave.service.js';
import * as members from '../../service/member.service.js';
import * as auth from '../../service/auth.service.js';
import * as db from '../../service/database.service.js';
import { esc, pageHeader, options, emptyState, badge, toast, openModal, confirmDialog, formData, statCard, attempt } from '../../service/ui.service.js';
import { today, addDays, dateLabel, number, workDays } from '../../service/format.service.js';

const KEY = 'pm.leave.filter';

const range = (l) => (l.fromDate === l.toDate ? dateLabel(l.fromDate) : `${dateLabel(l.fromDate)} – ${dateLabel(l.toDate)}`);
const typeBadge = (l) => {
  const t = leaves.typeOf(l.type);
  return `<span class="badge tone-${t.tone}">${t.icon} ${esc(t.key)}${l.halfDay ? ' · ½ hari' : ''}</span>`;
};

/** Form tambah / edit cuti. */
export function openLeaveForm({ id = '', preset = {}, onSaved } = {}) {
  const me = auth.currentMember();
  const l = id ? leaves.get(id) : { memberId: me?.id || '', fromDate: today(), toDate: today(), type: 'Cuti', ...preset };
  if (!l) return toast('Data cuti tidak ditemukan', 'error');
  const manage = auth.isAdmin() || me?.role === 'pm';
  const pickable = manage ? members.visible() : members.visible().filter((m) => m.id === me?.id);
  const modal = openModal({
    title: id ? 'Edit cuti' : '🌴 Catat cuti',
    body: `
      <form class="form" data-form>
        <div class="form-grid">
          <label class="field span-2"><span>Member *</span><select class="input" name="memberId" required ${manage ? 'data-search' : ''}>${options(pickable, l.memberId, { valueKey: 'id', labelKey: (m) => `${m.name}${m.team ? ' · ' + m.team : ''}`, empty: 'Pilih member' })}</select></label>
          <label class="field span-2"><span>Jenis</span><select class="input" name="type">${options(leaves.TYPES.map((t) => ({ k: t.key, l: `${t.icon} ${t.key}` })), l.type, { valueKey: 'k', labelKey: 'l' })}</select></label>
          <label class="field"><span>Mulai *</span><input class="input" type="date" name="fromDate" value="${esc(l.fromDate || '')}" required /></label>
          <label class="field"><span>Sampai *</span><input class="input" type="date" name="toDate" value="${esc(l.toDate || '')}" required /></label>
          <label class="field span-2 check"><input type="checkbox" name="halfDay" ${l.halfDay ? 'checked' : ''} /> <span>Setengah hari</span></label>
          <label class="field span-2"><span>Backup / PIC pengganti</span><select class="input" name="backupId" data-search>${options(members.visible(), l.backupId, { valueKey: 'id', labelKey: 'name', empty: '— tidak ada —' })}</select></label>
          <label class="field span-2"><span>Catatan</span><input class="input" name="note" value="${esc(l.note || '')}" placeholder="mis. bisa dihubungi via WA untuk urgent" /></label>
        </div>
        <div class="leave-impact" data-impact></div>
        <div class="form-actions">
          ${id && leaves.canEdit(l.memberId) ? '<button type="button" class="btn btn--danger-ghost mr-auto" data-del>Hapus</button>' : ''}
          <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
          <button class="btn btn--primary" type="submit">Simpan</button>
        </div>
      </form>`,
  });
  const form = modal.el.querySelector('[data-form]');
  const impact = () => {
    const v = { memberId: form.memberId.value, fromDate: form.fromDate.value, toDate: form.toDate.value || form.fromDate.value };
    const box = form.querySelector('[data-impact]');
    if (!v.memberId || !v.fromDate) return (box.innerHTML = '');
    const n = workDays(v.fromDate, v.toDate);
    const acts = leaves.impacted(v);
    box.innerHTML = `<p class="small muted">${number(form.halfDay.checked ? n / 2 : n)} hari kerja.${acts.length ? '' : ' Tidak ada activity yang beririsan.'}</p>
      ${acts.length ? `<p class="small text-amber">⚠️ ${acts.length} activity beririsan dengan cuti — pertimbangkan backup / geser jadwal:</p><ul class="small">${acts.slice(0, 8).map((a) => `<li>${esc(a.title)} <span class="muted">(${dateLabel(a.planStart)} – ${dateLabel(a.planEnd)})</span></li>`).join('')}${acts.length > 8 ? `<li class="muted">+${acts.length - 8} lainnya</li>` : ''}</ul>` : ''}`;
  };
  ['memberId', 'fromDate', 'toDate', 'halfDay'].forEach((n) => form[n].addEventListener('change', impact));
  form.fromDate.addEventListener('change', () => {
    if (!form.toDate.value || form.toDate.value < form.fromDate.value) form.toDate.value = form.fromDate.value;
    impact();
  });
  impact();
  form.querySelector('[data-cancel]').onclick = modal.close;
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Hapus data cuti ini?', { okText: 'Hapus', danger: true }))) return;
    if (await attempt(() => leaves.remove(id).then(() => true), 'Cuti dihapus')) {
      modal.close();
      onSaved?.();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = formData(form);
    v.halfDay = form.halfDay.checked;
    if (await attempt(() => leaves.save(id, v).then(() => true), id ? 'Cuti diperbarui' : 'Cuti dicatat — tim terkait akan mendapat notifikasi')) {
      modal.close();
      onSaved?.();
    }
  });
}

export default {
  path: '/leave',
  watch: ['leaves', 'members', 'activities', 'projects', 'clients', 'settings'],
  title: 'Cuti Tim',
  render(el) {
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    } catch { /* abaikan */ }
    const f = { scope: 'upcoming', team: '', q: '', ...saved };
    const missing = db.missingTables.has('pm_leaves');

    el.innerHTML = `
      ${pageHeader({ title: 'Cuti Tim', subtitle: 'Siapa yang cuti, kapan, dan siapa backup-nya — tim terkait mendapat notifikasi', icon: '🌴',
        actions: missing ? '' : '<button class="btn btn--primary" data-add>+ Catat cuti</button>' })}
      ${missing ? `<div class="card">${emptyState('🛠️', 'Tabel cuti belum dibuat', 'Jalankan service/database/023_leaves.sql di Supabase (SQL Editor), lalu muat ulang aplikasi.')}</div>` : '<div data-body></div>'}`;
    if (missing) return;

    const draw = () => {
      try {
        sessionStorage.setItem(KEY, JSON.stringify(f));
      } catch { /* abaikan */ }
      const t = today();
      const all = leaves.list();
      const now = all.filter((l) => leaves.phase(l, t).key === 'now');
      const week = all.filter((l) => l.fromDate > t && l.fromDate <= addDays(t, 7));
      const me = auth.currentMember();
      const mineRel = leaves.forColleagues(me, 14);
      const teams = [...new Set(members.visible().map((m) => m.team).filter(Boolean))].sort();
      const rows = all
        .filter((l) => (f.scope === 'upcoming' ? l.toDate >= t : f.scope === 'now' ? leaves.phase(l, t).key === 'now' : true))
        .filter((l) => !f.team || members.get(l.memberId)?.team === f.team)
        .filter((l) => !f.q || `${members.nameOf(l.memberId)} ${l.type} ${l.note} ${members.nameOf(l.backupId)}`.toLowerCase().includes(f.q.toLowerCase()))
        .sort((a, b) => (f.scope === 'all' ? b.fromDate.localeCompare(a.fromDate) : a.fromDate.localeCompare(b.fromDate)));

      el.querySelector('[data-body]').innerHTML = `
        <div class="stats">
          ${statCard({ label: 'Cuti hari ini', value: number(now.length), hint: esc(now.map((l) => members.nameOf(l.memberId)).join(', ') || '-'), tone: 'green', icon: '🌴' })}
          ${statCard({ label: 'Mulai 7 hari ke depan', value: number(week.length), hint: esc(week.map((l) => members.nameOf(l.memberId)).join(', ') || '-'), tone: 'blue', icon: '📅' })}
          ${statCard({ label: 'Rekan terkait cuti (14 hari)', value: number(mineRel.length), hint: me ? 'satu tim / client / project dengan Anda' : '-', tone: 'amber', icon: '👥' })}
          ${statCard({ label: 'Total tercatat', value: number(all.length), tone: 'gray', icon: '🗂️' })}
        </div>
        <section class="card">
          <div class="card__head">
            <div class="chips">${[['upcoming', 'Sedang & akan datang'], ['now', 'Hari ini'], ['all', 'Semua']].map(([k, l]) => `<button class="chip ${f.scope === k ? 'chip--on' : ''}" data-scope="${k}">${l}</button>`).join('')}</div>
            <div class="row gap-sm">
              <select class="input input--sm" data-team>${options(teams, f.team, { empty: 'Semua tim' })}</select>
              <input class="input input--sm" data-q placeholder="Cari nama, jenis, catatan…" value="${esc(f.q)}" />
            </div>
          </div>
          ${rows.length
            ? `<div class="table-wrap"><table class="table table--compact table--stack">
                <thead><tr><th>Member</th><th>Tanggal</th><th class="num">Hari kerja</th><th>Jenis</th><th>Backup</th><th>Activity terdampak</th><th>Catatan</th><th>Status</th><th></th></tr></thead>
                <tbody>${rows
                  .map((l) => {
                    const m = members.get(l.memberId);
                    const ph = leaves.phase(l, t);
                    const imp = l.toDate >= t ? leaves.impacted(l).length : 0;
                    return `<tr>
                      <td><div class="row gap-sm">${members.avatar(m, 26)}<div><b>${esc(m?.name || '?')}</b><br /><small class="muted">${esc(m?.team || '-')}</small></div></div></td>
                      <td class="nowrap">${range(l)}</td>
                      <td class="num">${number(leaves.duration(l))}</td>
                      <td>${typeBadge(l)}</td>
                      <td>${l.backupId ? esc(members.nameOf(l.backupId)) : '<span class="muted">-</span>'}</td>
                      <td>${imp ? `<a href="#/activity?member=${esc(l.memberId)}" class="text-amber">⚠️ ${imp} activity</a>` : '<span class="muted">-</span>'}</td>
                      <td class="small">${esc(l.note || '')}</td>
                      <td>${badge(ph.label, ph.tone)}</td>
                      <td>${leaves.canEdit(l.memberId) ? `<button class="btn btn--icon btn--ghost btn--sm" data-edit="${esc(l.id)}" title="Edit">✏️</button>` : ''}</td>
                    </tr>`;
                  })
                  .join('')}</tbody>
              </table></div>`
            : emptyState('🌴', 'Belum ada cuti', f.scope === 'all' ? 'Klik "+ Catat cuti" untuk menambahkan.' : 'Tidak ada yang sedang / akan cuti.')}
          <p class="muted small">Tim terkait (satu tim, client yang sama, atau satu project) mendapat notifikasi di aplikasi saat cuti dicatat & di pop-up reminder harian. Hari cuti mengurangi kapasitas %workload member.</p>
        </section>`;

      const body = el.querySelector('[data-body]');
      body.querySelectorAll('[data-scope]').forEach((b) => b.addEventListener('click', () => ((f.scope = b.dataset.scope), draw())));
      body.querySelector('[data-team]').addEventListener('change', (e) => ((f.team = e.target.value), draw()));
      const q = body.querySelector('[data-q]');
      q.addEventListener('change', () => ((f.q = q.value.trim()), draw()));
      body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openLeaveForm({ id: b.dataset.edit, onSaved: draw })));
    };
    el.querySelector('[data-add]').addEventListener('click', () => openLeaveForm({ onSaved: draw }));
    draw();
  },
};
