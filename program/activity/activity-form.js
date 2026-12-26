/**
 * Form Activity (modal) — timeline target (rencana) & realtime (aktual),
 * progress, status, prioritas, dan member yang mengerjakan.
 */
import * as activities from '../../service/activity.service.js';
import * as projects from '../../service/project.service.js';
import * as members from '../../service/member.service.js';
import * as master from '../../service/master.service.js';
import * as clients from '../../service/client.service.js';
import * as auth from '../../service/auth.service.js';
import { esc, openModal, options, toast, formData, confirmDialog } from '../../service/ui.service.js';
import { today, addDays, workDays } from '../../service/format.service.js';

export function openActivityForm({ id = '', preset = {}, onSaved } = {}) {
  const a = id ? activities.get(id) : { status: 'backlog', priority: 'medium', progress: 0, planStart: today(), planEnd: addDays(today(), 2), ...preset };
  // hanya project yang belum selesai; project activity yang sedang diedit tetap muncul
  const projectList = projects.list().filter((p) => !master.isClosed(p.status) || p.id === a.projectId);
  // Maintenance per bank: semua client yang di-handle user (client activity yang sedang diedit tetap muncul)
  const clientList = clients.list().filter((c) => (c.active !== false && auth.canClient(c.id)) || c.id === a.clientId);
  const scope = activities.scopeKey(a);
  const scopeOpts = () => {
    const opt = (value, label) => `<option value="${esc(value)}" ${value === scope ? 'selected' : ''}>${esc(label)}</option>`;
    return `${opt('', 'Internal / tanpa project')}
      <optgroup label="🛠 Maintenance bank">${clientList.map((c) => opt(activities.MNT + c.id, `Maintenance ${c.code}${c.name && c.name !== c.code ? ' — ' + c.name : ''}`)).join('')}</optgroup>
      <optgroup label="📁 Project berjalan">${projectList.map((p) => opt(p.id, `${p.code} — ${p.title || p.type}`)).join('')}</optgroup>`;
  };
  const clientOfScope = (value) => (String(value || '').startsWith(activities.MNT) ? value.slice(activities.MNT.length) : projects.get(value)?.clientId || '');
  const memberOpts = (value) => {
    const cid = clientOfScope(value);
    const list = cid ? members.handlersOf(cid) : members.visible();
    // pastikan member yang sedang terpilih tetap ada di daftar
    const current = a.memberId && !list.some((m) => m.id === a.memberId) ? [members.get(a.memberId)].filter(Boolean) : [];
    return options([...list, ...current], a.memberId, { valueKey: 'id', labelKey: (m) => `${m.name}${m.team ? ' · ' + m.team : ''}`, empty: '— Belum di-assign —' });
  };

  const modal = openModal({
    title: id ? 'Edit Activity' : 'Activity Baru',
    wide: true,
    body: `
      <form class="form" data-form>
        <div class="form-grid">
          <label class="field span-2"><span>Judul activity *</span><input class="input" name="title" required value="${esc(a.title || '')}" /></label>
          <label class="field"><span>Project / Maintenance</span><select class="input" name="projectId" data-search>${scopeOpts()}</select></label>
          <label class="field"><span>Member</span><select class="input" name="memberId" data-member data-search>${memberOpts(scope)}</select></label>
          <label class="field span-4"><span>Deskripsi</span><textarea class="input" name="description" rows="2">${esc(a.description || '')}</textarea></label>
        </div>
        <fieldset>
          <legend>🎯 Timeline Target</legend>
          <div class="form-grid">
            <label class="field"><span>Mulai</span><input class="input" type="date" name="planStart" value="${esc(a.planStart || '')}" /></label>
            <label class="field"><span>Selesai</span><input class="input" type="date" name="planEnd" value="${esc(a.planEnd || '')}" /></label>
            <label class="field"><span>Alokasi (jam/hari)</span><input class="input num" type="number" min="0" max="24" step="0.5" name="allocHours" value="${esc(Number(a.allocHours) || '')}" placeholder="default" />
              <span class="chips chips--xs">${[1, 2, 4, 8].map((h) => `<button type="button" class="chip" data-alloc="${h}">${h === 4 ? '½ hari (4 jam)' : h === 8 ? 'Full (8 jam)' : h + ' jam'}</button>`).join('')}</span></label>
            <label class="field"><span>Estimasi jam total <small class="muted">(opsional)</small></span><input class="input num" type="number" min="0" step="0.5" name="planHours" value="${esc(Number(a.planHours) && Math.round(Number(a.planHours)) !== workDays(a.planStart, a.planEnd) * 8 ? a.planHours : '')}" placeholder="kosong = pakai alokasi" /></label>
            <div class="field span-4"><p class="muted small" data-days></p></div>
          </div>
        </fieldset>
        <fieldset>
          <legend>⚡ Timeline Realtime</legend>
          <div class="form-grid">
            <label class="field"><span>Mulai aktual</span><input class="input" type="date" name="actualStart" value="${esc(a.actualStart || '')}" /></label>
            <label class="field"><span>Selesai aktual</span><input class="input" type="date" name="actualEnd" value="${esc(a.actualEnd || '')}" /></label>
            <label class="field"><span>Status</span><select class="input" name="status">${options(master.ACTIVITY_STATUS, a.status, { valueKey: 'key', labelKey: 'label' })}</select></label>
            <label class="field"><span>Prioritas</span><select class="input" name="priority">${options(master.PRIORITIES, a.priority, { valueKey: 'key', labelKey: 'label' })}</select></label>
            <label class="field span-4"><span>Progress: <b data-pct>${a.progress || 0}%</b></span><input type="range" min="0" max="100" step="5" name="progress" value="${a.progress || 0}" /></label>
          </div>
          <div class="row gap-sm">
            <button type="button" class="btn btn--ghost btn--sm" data-same-target title="Isi Mulai & Selesai aktual = tanggal target, status Done">📋 Realtime = Target</button>
            <p class="muted small grow" style="margin:0">Tanggal aktual terisi otomatis saat status berubah (In Progress → mulai, Done → selesai).</p>
          </div>
        </fieldset>
        <div class="form-actions">
          ${id && activities.canDelete(a) ? '<button type="button" class="btn btn--danger-ghost mr-auto" data-del>Hapus</button>' : ''}
          <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
          <button class="btn btn--primary" type="submit">Simpan</button>
        </div>
      </form>`,
  });

  const form = modal.el.querySelector('[data-form]');
  const daysEl = form.querySelector('[data-days]');
  const showDays = () => {
    const n = workDays(form.planStart.value, form.planEnd.value);
    const alloc = Number(form.allocHours.value) || 0;
    const est = Number(form.planHours.value) || 0;
    const scope = String(form.projectId.value || '');
    const kind = id && String(id).startsWith('sla-') ? 'sla' : id && String(id).startsWith('sdlc-') ? 'step' : scope.startsWith(activities.MNT) ? 'maintenance' : scope ? 'project' : 'internal';
    const def = Number(master.workloadDefaults()[kind]) || 0;
    const perDay = alloc || (est && n ? est / n : def);
    const how = alloc ? 'alokasi' : est ? `estimasi ${est} jam ÷ ${n} hari` : `default ${master.WORKLOAD_KINDS.find((k) => k.key === kind)?.label || kind} (Setting)`;
    daysEl.textContent = n ? `${n} hari kerja · dihitung di workload ±${Math.round(perDay * 10) / 10} jam/hari (${how})` : '';
  };
  form.querySelectorAll('[data-alloc]').forEach((b) => b.addEventListener('click', () => {
    form.allocHours.value = b.dataset.alloc;
    showDays();
  }));
  form.allocHours.addEventListener('input', showDays);
  form.planHours.addEventListener('input', showDays);
  showDays();
  form.planStart.addEventListener('change', () => {
    if (form.planEnd.value && form.planEnd.value < form.planStart.value) form.planEnd.value = form.planStart.value;
    showDays();
  });
  form.planEnd.addEventListener('change', showDays);
  form.projectId.addEventListener('change', () => {
    form.memberId.innerHTML = memberOpts(form.projectId.value);
    showDays();
  });
  form.progress.addEventListener('input', () => (form.querySelector('[data-pct]').textContent = form.progress.value + '%'));
  form.status.addEventListener('change', () => {
    if (form.status.value === 'done') {
      form.progress.value = 100;
      form.querySelector('[data-pct]').textContent = '100%';
    }
  });
  // isi tanggal realtime sama dengan tanggal target (selesai sesuai rencana)
  form.querySelector('[data-same-target]').onclick = () => {
    if (!form.planStart.value || !form.planEnd.value) return toast('Isi dulu tanggal target Mulai & Selesai', 'error');
    form.actualStart.value = form.planStart.value;
    form.actualEnd.value = form.planEnd.value;
    form.status.value = 'done';
    form.progress.value = 100;
    form.querySelector('[data-pct]').textContent = '100%';
    toast('Tanggal realtime = target, status Done — klik Simpan');
  };
  form.querySelector('[data-cancel]').onclick = modal.close;

  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Hapus activity "${a.title}"?`, { okText: 'Hapus', danger: true }))) return;
    try {
      await activities.remove(id);
      toast('Activity dihapus');
      modal.close();
      onSaved?.();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = formData(form);
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const saved = await activities.save(id, v);
      toast(id ? 'Activity diperbarui' : 'Activity ditambahkan');
      modal.close();
      onSaved?.(saved);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}
