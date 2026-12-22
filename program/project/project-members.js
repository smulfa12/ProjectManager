/**
 * Detail Project — Tab Member project: assign member & peran.
 */
import * as projects from '../../service/project.service.js';
import * as clients from '../../service/client.service.js';
import * as activities from '../../service/activity.service.js';
import * as members from '../../service/member.service.js';
import { esc, options, toast, attempt } from '../../service/ui.service.js';
import { md } from '../../service/format.service.js';

export function tabMembers(el, p, redraw) {
  let rows = (p.members || []).map((m) => ({ ...m }));
  const candidates = () => members.handlersOf(p.clientId);

  const draw = () => {
    const total = rows.reduce((s, r) => s + (Number(r.mandays) || 0), 0);
    const acts = activities.ofProject(p.id);
    el.innerHTML = `
      <section class="card">
        <div class="card__head">
          <h3>Member Assignment</h3>
          <span class="muted small">Alokasi ${md(total)} dari ${md(p.mandays)} project ${total > p.mandays ? '<span class="badge tone-red">melebihi mandays</span>' : ''}</span>
        </div>
        <table class="table">
          <thead><tr><th>Member</th><th>Role di project</th><th class="num" style="width:140px">Mandays</th><th class="num">Activity</th><th class="num">Progress</th><th></th></tr></thead>
          <tbody>
            ${rows
              .map((r, i) => {
                const mine = acts.filter((a) => a.memberId === r.memberId);
                const avg = mine.length ? Math.round(mine.reduce((s, a) => s + (Number(a.progress) || 0), 0) / mine.length) : 0;
                const opts = [...candidates(), members.get(r.memberId)].filter((m, j, arr) => m && arr.findIndex((x) => x?.id === m.id) === j);
                return `
                <tr>
                  <td><select class="input input--sm" data-i="${i}" data-k="memberId">${options(opts, r.memberId, { valueKey: 'id', labelKey: (m) => `${m.name}${m.team ? ' · ' + m.team : ''}`, empty: 'Pilih member' })}</select></td>
                  <td><input class="input input--sm" data-i="${i}" data-k="role" value="${esc(r.role || '')}" placeholder="cth. Developer" /></td>
                  <td><input class="input input--sm num" type="number" min="0" step="0.5" data-i="${i}" data-k="mandays" value="${esc(r.mandays ?? '')}" /></td>
                  <td class="num">${mine.length}</td>
                  <td class="num">${mine.length ? avg + '%' : '-'}</td>
                  <td class="actions"><button class="btn btn--icon btn--ghost btn--sm" data-rm="${i}" title="Hapus">✕</button></td>
                </tr>`;
              })
              .join('') || '<tr><td colspan="6" class="muted center">Belum ada member di project ini.</td></tr>'}
          </tbody>
        </table>
        <div class="form-actions">
          <button class="btn btn--ghost mr-auto" data-add>+ Tambah member</button>
          <input class="input input--sm" data-note placeholder="Catatan (opsional, masuk History)" style="max-width:320px" />
          <button class="btn btn--primary" data-save>Simpan assignment</button>
        </div>
        <p class="muted small">Pilihan member = user yang meng-handle client ${esc(clients.nameOf(p.clientId))} (atur di Pengaturan → User & Akses).</p>
      </section>`;

    el.querySelectorAll('[data-k]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const r = rows[inp.dataset.i];
        r[inp.dataset.k] = inp.dataset.k === 'mandays' ? Number(inp.value) || 0 : inp.value;
        if (inp.dataset.k !== 'role') draw();
      })
    );
    el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => (rows.splice(Number(b.dataset.rm), 1), draw())));
    el.querySelector('[data-add]').onclick = () => {
      const used = new Set(rows.map((r) => r.memberId));
      const next = candidates().find((m) => !used.has(m.id));
      rows.push({ memberId: next?.id || '', role: next?.team || '', mandays: 0 });
      draw();
    };
    el.querySelector('[data-save]').onclick = async () => {
      const clean = rows.filter((r) => r.memberId);
      if (new Set(clean.map((r) => r.memberId)).size !== clean.length) return toast('Member yang sama dipilih dua kali', 'error');
      const ok = await attempt(() => projects.setMembers(p.id, clean, el.querySelector('[data-note]').value.trim()), 'Assignment disimpan');
      if (ok) redraw();
    };
  };
  draw();
}

/* ---------- Tab: History ---------- */
