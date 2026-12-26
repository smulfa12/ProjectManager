/**
 * Menu — Need Attention
 * Catatan hal yang perlu diperhatikan per client (isu, risiko, eskalasi, komitmen, dll.):
 * prioritas, status, PIC, target & tindak lanjut. Ikut masuk Laporan PPT ({{attention.*}}).
 */
import * as attention from '../../service/attention.service.js';
import * as clients from '../../service/client.service.js';
import * as projects from '../../service/project.service.js';
import * as members from '../../service/member.service.js';
import * as auth from '../../service/auth.service.js';
import * as master from '../../service/master.service.js';
import { jiraLink } from '../shared/project-table.js';
import { esc, pageHeader, options, emptyState, badge, toast, openModal, confirmDialog, formData, statCard } from '../../service/ui.service.js';
import { dateLabel, dateTimeLabel, daysUntil } from '../../service/format.service.js';

const KEY = 'pm.attention';

/** Form tambah / edit catatan. */
export function openAttentionForm({ id = '', clientId = '', preset = {}, onSaved } = {}) {
  const a = id ? attention.list({ scope: '' }).find((x) => x.id === id) : { clientId, priority: 'Sedang', status: 'Open', ...preset };
  if (!a) return toast('Catatan tidak ditemukan', 'error');
  const clientList = clients.list().filter((c) => auth.canClient(c.id));
  const projectOpts = (cid) =>
    options(
      // hanya tiket yang belum selesai (tiket yang sudah terkait tetap ditampilkan)
      projects.list().filter((p) => p.clientId === cid && (!master.isClosed(p.status) || p.id === a.projectId)),
      a.projectId,
      { valueKey: 'id', labelKey: (p) => `${p.jiraNo || p.code} — ${p.title || p.outstanding || ''}`.slice(0, 90), empty: '— tidak terkait tiket —' }
    );
  const picChoices = (cid) => [...new Set([...members.visible().map((m) => m.name), ...clients.pics(cid).map((x) => x.name)])].sort();
  const modal = openModal({
    title: id ? 'Edit catatan Need Attention' : '⚠️ Catatan Need Attention baru',
    wide: true,
    body: `
      <form class="form" data-form>
        <div class="form-grid">
          <label class="field span-2"><span>Client *</span><select class="input" name="clientId" required data-search>${options(clientList, a.clientId, { valueKey: 'id', labelKey: 'name', empty: 'Pilih client' })}</select></label>
          <label class="field span-2"><span>Terkait tiket (opsional)</span><select class="input" name="projectId" data-projects data-search>${projectOpts(a.clientId)}</select></label>
          <label class="field span-4"><span>Judul *</span><input class="input" name="title" required value="${esc(a.title || '')}" placeholder="cth. Bank minta percepatan Live sebelum akhir bulan" /></label>
          <label class="field span-2"><span>Detail / kondisi</span><textarea class="input" name="detail" rows="4">${esc(a.detail || '')}</textarea></label>
          <label class="field span-2"><span>Tindak lanjut / next step</span><textarea class="input" name="action" rows="4">${esc(a.action || '')}</textarea></label>
          <label class="field"><span>Prioritas</span><select class="input" name="priority">${options(attention.PRIORITIES.map((p) => p.key), a.priority)}</select></label>
          <label class="field"><span>Status</span><select class="input" name="status">${options(attention.STATUSES.map((s) => s.key), a.status)}</select></label>
          <label class="field"><span>PIC</span><input class="input" name="pic" list="pm-att-pic" value="${esc(a.pic || '')}" /><datalist id="pm-att-pic">${options(picChoices(a.clientId))}</datalist></label>
          <label class="field"><span>Target</span><input class="input" type="date" name="dueDate" value="${esc(a.dueDate || '')}" /></label>
        </div>
        ${id ? `<p class="muted small">Dibuat ${esc(a.createdBy || '-')} · ${dateTimeLabel(a.createdAt)}${a.doneAt ? ` · selesai ${dateTimeLabel(a.doneAt)}` : ''}</p>` : ''}
        <div class="form-actions">
          ${id ? '<button type="button" class="btn btn--ghost mr-auto" data-del>🗑️ Hapus</button>' : ''}
          <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
          <button class="btn btn--primary" type="submit">💾 Simpan</button>
        </div>
      </form>`,
  });
  const form = modal.el.querySelector('[data-form]');
  form.querySelector('[data-cancel]').onclick = modal.close;
  form.clientId.addEventListener('change', () => {
    form.projectId.innerHTML = projectOpts(form.clientId.value);
    modal.el.querySelector('#pm-att-pic').innerHTML = options(picChoices(form.clientId.value));
  });
  form.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Hapus catatan "${a.title}"?`, { okText: 'Hapus', danger: true }))) return;
    try {
      await attention.remove(id);
      toast('Catatan dihapus');
      modal.close();
      onSaved?.();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await attention.save(id, formData(form));
      toast('Catatan disimpan');
      modal.close();
      onSaved?.();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

/** Kartu satu catatan. */
export function attentionItem(a, { showClient = false } = {}) {
  const pr = attention.priorityOf(a.priority);
  const p = a.projectId ? projects.get(a.projectId) : null;
  const late = attention.isLate(a);
  const left = a.dueDate ? daysUntil(a.dueDate) : null;
  return `
    <article class="att-item is-${pr.tone} ${attention.isDone(a) ? 'is-done' : ''}" data-att="${esc(a.id)}">
      <div class="att-item__head">
        ${badge(a.priority, pr.tone)}
        <b class="att-item__title">${esc(a.title)}</b>
        <select class="input input--sm att-status" data-att-status title="Ubah status">${options(attention.STATUSES.map((s) => s.key), a.status)}</select>
        <button class="btn btn--icon btn--ghost btn--sm" data-att-edit title="Edit">✏️</button>
      </div>
      ${a.detail ? `<p class="att-item__text">${esc(a.detail)}</p>` : ''}
      ${a.action ? `<p class="att-item__text"><span class="muted small">Tindak lanjut:</span> ${esc(a.action)}</p>` : ''}
      <div class="att-item__meta small muted">
        ${showClient ? `<span>🏦 ${esc(clients.nameOf(a.clientId))}</span>` : ''}
        ${a.pic ? `<span>👤 ${esc(a.pic)}</span>` : ''}
        ${a.dueDate ? `<span class="${late ? 'text-red' : ''}">🎯 ${dateLabel(a.dueDate)}${late ? ` · lewat ${-left} hari` : !attention.isDone(a) && left <= 7 ? ` · ${left} hari lagi` : ''}</span>` : ''}
        ${p ? `<a href="#/project/detail?id=${esc(p.id)}">🔗 ${esc(p.jiraNo || p.code)}</a>` : ''}
        <span>✍️ ${esc(a.createdBy || '-')} · ${dateLabel(a.createdAt.slice(0, 10))}</span>
        ${a.doneAt ? `<span class="text-green">✓ selesai ${dateLabel(a.doneAt.slice(0, 10))}</span>` : ''}
      </div>
    </article>`;
}

/** Pasang aksi (ubah status, edit) pada daftar catatan. */
export function bindAttention(root, redraw) {
  root.querySelectorAll('[data-att]').forEach((el) => {
    const id = el.dataset.att;
    el.querySelector('[data-att-edit]').onclick = () => openAttentionForm({ id, onSaved: redraw });
    el.querySelector('[data-att-status]').addEventListener('change', async (e) => {
      try {
        await attention.setStatus(id, e.target.value);
        toast(`Status: ${e.target.value}`);
        redraw();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

export default {
  path: '/attention',
  title: 'Need Attention',
  render(el) {
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    } catch { /* abaikan */ }
    const f = { clientId: '', scope: 'open', priority: '', q: '', ...saved };
    const clientList = clients.list().filter((c) => auth.canClient(c.id));

    el.innerHTML = `
      ${pageHeader({ title: 'Need Attention', subtitle: 'Catatan hal yang perlu diperhatikan per client — isu, risiko, eskalasi, komitmen', icon: '⚠️',
        actions: '<button class="btn btn--primary" data-new>+ Catatan baru</button>' })}
      <div class="stats stats--sm" data-stats></div>
      <div class="card meeting-bar">
        <label class="field"><span>Client</span><select class="input input--sm" data-f="clientId">${options(clientList, f.clientId, { valueKey: 'id', labelKey: 'name', empty: 'Semua client' })}</select></label>
        <label class="field"><span>Status</span><select class="input input--sm" data-f="scope">${options([{ k: 'open', l: 'Belum selesai' }, { k: 'done', l: 'Selesai' }, { k: '', l: 'Semua' }], f.scope, { valueKey: 'k', labelKey: 'l' })}</select></label>
        <label class="field"><span>Prioritas</span><select class="input input--sm" data-f="priority">${options(attention.PRIORITIES.map((p) => p.key), f.priority, { empty: 'Semua' })}</select></label>
        <label class="field meeting-search"><span>Cari</span><input class="input input--sm" data-f="q" value="${esc(f.q)}" placeholder="Judul, detail, PIC, No Jira…" /></label>
      </div>
      <section class="card sug" data-sug></section>
      <div data-body></div>`;

    const body = el.querySelector('[data-body]');
    const sugEl = el.querySelector('[data-sug]');
    const drawSug = () => {
      const all = attention.suggestions({ clientId: f.clientId });
      const rule = attention.SUGGEST_RULES.some((r) => r.key === f.sugRule) ? f.sugRule : '';
      const rows = all.filter((s) => !rule || s.rule === rule);
      const shown = f.sugAll ? rows : rows.slice(0, 15);
      const hidden = attention.hiddenCount();
      sugEl.innerHTML = `
        <div class="card__head">
          <h3>💡 Saran Need Attention <span class="muted small">${all.length} tiket terdeteksi otomatis — belum punya catatan</span></h3>
          <button class="btn btn--ghost btn--sm" data-sug-toggle>${f.sugOpen === false ? 'Tampilkan ▾' : 'Sembunyikan ▴'}</button>
        </div>
        ${f.sugOpen === false ? '' : `
        <div class="sug-chips">
          <button class="chip ${!rule ? 'chip--on' : ''}" data-sug-rule="">Semua <b>${all.length}</b></button>
          ${attention.SUGGEST_RULES.map((r) => `<button class="chip ${rule === r.key ? 'chip--on' : ''}" data-sug-rule="${r.key}" title="${esc(r.hint)}">${r.icon} ${esc(r.label)} <b>${all.filter((s) => s.rule === r.key).length}</b></button>`).join('')}
        </div>
        ${rows.length ? `<div class="sug-list">${shown.map((s, i) => sugItem(s, i)).join('')}</div>` : `<p class="muted small">✅ Tidak ada saran${rule ? ' untuk kategori ini' : ''}.</p>`}
        <div class="row-between small muted sug-foot">
          <span>${rows.length > shown.length ? `<button type="button" class="btn-link" data-sug-all>Tampilkan semua (${rows.length})</button>` : ''}</span>
          <span>${hidden ? `${hidden} saran diabaikan · <button type="button" class="btn-link" data-sug-reset>tampilkan lagi</button>` : ''}</span>
        </div>`}`;
      const save = () => sessionStorage.setItem(KEY, JSON.stringify(f));
      sugEl.querySelector('[data-sug-toggle]').onclick = () => ((f.sugOpen = f.sugOpen === false), save(), drawSug());
      sugEl.querySelectorAll('[data-sug-rule]').forEach((b) => (b.onclick = () => ((f.sugRule = b.dataset.sugRule), (f.sugAll = false), save(), drawSug())));
      sugEl.querySelector('[data-sug-all]')?.addEventListener('click', () => ((f.sugAll = true), drawSug()));
      sugEl.querySelector('[data-sug-reset]')?.addEventListener('click', () => (attention.undismissAll(), drawSug()));
      sugEl.querySelectorAll('[data-sug-i]').forEach((row) => {
        const s = shown[Number(row.dataset.sugI)];
        row.querySelector('[data-sug-add]').onclick = () => {
          const r = attention.ruleOf(s.rule);
          const p = s.project;
          openAttentionForm({
            clientId: p.clientId,
            preset: {
              projectId: p.id,
              title: `${r.label} — ${p.jiraNo || p.code}: ${p.title || p.outstanding || ''}`.slice(0, 200),
              detail: s.reasons.join('\n'),
              priority: r.priority,
              pic: p.picMlpt || '',
            },
            onSaved: draw,
          });
        };
        row.querySelector('[data-sug-skip]').onclick = () => {
          attention.dismiss(s.project.id, s.rule);
          toast('Saran diabaikan');
          drawSug();
        };
      });
    };
    const sugItem = (s, i) => {
      const r = attention.ruleOf(s.rule);
      const p = s.project;
      return `
        <div class="sug-item" data-sug-i="${i}">
          <span class="sug-item__rule" title="${esc(r.hint)}">${r.icon}</span>
          <div class="sug-item__main">
            <div class="sug-item__head"><b>${esc(r.label)}</b> · <span class="muted">${esc(clients.nameOf(p.clientId))}</span> · ${jiraLink(p)}
              <a class="project-link" href="#/project/detail?id=${esc(p.id)}">${esc((p.title || p.outstanding || p.code || '-').slice(0, 90))}</a> ${badge(p.status || '-', master.statusOf(p.status).tone)}</div>
            <div class="small muted">${s.reasons.map(esc).join(' · ')}</div>
          </div>
          <div class="sug-item__act">
            <button class="btn btn--primary btn--sm" data-sug-add>+ Catatan</button>
            <button class="btn btn--ghost btn--sm" data-sug-skip title="Sembunyikan saran ini">Abaikan</button>
          </div>
        </div>`;
    };
    const draw = () => {
      drawSug();
      sessionStorage.setItem(KEY, JSON.stringify(f));
      const open = attention.list({ clientId: f.clientId, scope: 'open' });
      el.querySelector('[data-stats]').innerHTML = `
        ${statCard({ label: 'Belum selesai', value: open.length, tone: open.length ? 'amber' : 'green', icon: '⚠️' })}
        ${statCard({ label: 'Prioritas tinggi', value: open.filter((a) => a.priority === 'Tinggi').length, tone: 'red', icon: '🔥' })}
        ${statCard({ label: 'Lewat target', value: open.filter(attention.isLate).length, tone: 'red', icon: '⏰' })}
        ${statCard({ label: 'Client terdampak', value: new Set(open.map((a) => a.clientId)).size, tone: 'blue', icon: '🏦' })}`;
      const rows = attention.list(f);
      if (!rows.length) {
        body.innerHTML = `<div class="card">${emptyState('✅', f.scope === 'open' ? 'Tidak ada yang perlu perhatian' : 'Tidak ada catatan', 'Tambah catatan lewat tombol "+ Catatan baru".')}</div>`;
        return;
      }
      const groups = new Map();
      rows.forEach((a) => groups.set(a.clientId, [...(groups.get(a.clientId) || []), a]));
      body.innerHTML = [...groups.entries()]
        .sort(([a], [b]) => clients.nameOf(a).localeCompare(clients.nameOf(b)))
        .map(([cid, list]) => {
          const c = clients.get(cid);
          return `
          <section class="card att-group">
            <div class="card__head">
              <h3 class="row gap-sm">${c?.logo ? clients.logoHtml(c, 28) : '🏦'} <a href="#/client/detail?id=${esc(cid)}">${esc(clients.nameOf(cid))}</a>
                <span class="muted small">${list.filter((a) => !attention.isDone(a)).length} belum selesai</span></h3>
              <button class="btn btn--ghost btn--sm" data-new-for="${esc(cid)}">+ Catatan</button>
            </div>
            <div class="att-list">${list.map((a) => attentionItem(a)).join('')}</div>
          </section>`;
        })
        .join('');
      bindAttention(body, draw);
      body.querySelectorAll('[data-new-for]').forEach((b) => (b.onclick = () => openAttentionForm({ clientId: b.dataset.newFor, onSaved: draw })));
    };
    el.querySelector('[data-new]').onclick = () => openAttentionForm({ clientId: f.clientId, onSaved: draw });
    el.querySelectorAll('[data-f]').forEach((inp) =>
      inp.addEventListener(inp.tagName === 'INPUT' ? 'input' : 'change', () => {
        f[inp.dataset.f] = inp.value;
        draw();
      })
    );
    draw();
  },
};
