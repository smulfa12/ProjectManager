/**
 * Tab "🧩 Object" di detail PRL/CR — input object yang diubah tiket (paste tabel dari Excel),
 * daftar object tiket, dan status Pending / Diterapkan ke Latest Version (saat tiket Live).
 */
import * as objects from '../../service/object.service.js';
import * as projects from '../../service/project.service.js';
import * as auth from '../../service/auth.service.js';
import { esc, emptyState, badge, toast, attempt, openModal, confirmDialog } from '../../service/ui.service.js';
import { dateTimeLabel } from '../../service/format.service.js';

const { fmtStamp, fmtDate } = objects;

export function tabObjects(el, p, redraw) {
  if (!objects.isLoaded(p.clientId)) {
    el.innerHTML = '<div class="card"><p class="muted">⏳ Memuat data object…</p></div>';
    objects.load(p.clientId).then(() => el.isConnected && objects.isLoaded(p.clientId) && tabObjects(el, p, redraw)).catch((err) => (el.innerHTML = `<div class="card text-red">${esc(err.message)}</div>`));
    return;
  }
  const list = objects.changes({ projectId: p.id });
  const pending = list.filter((c) => !c.appliedAt);
  const live = objects.isLive(p.status);
  el.innerHTML = `
    <div class="card">
      <div class="card__head">
        <h3>🧩 Object yang diubah <span class="muted small">${list.length} object · ${pending.length} pending</span></h3>
        <div class="row gap-sm">
          ${pending.length && live ? '<button class="btn btn--ghost btn--sm" data-obj-apply>⤴️ Terapkan ke Latest Version</button>' : ''}
          ${list.length ? '<button class="btn btn--ghost btn--sm" data-obj-export>⬇️ Excel</button>' : ''}
          <button class="btn btn--primary btn--sm" data-obj-add>📋 Input object (paste)</button>
        </div>
      </div>
      <p class="muted small">${live
        ? 'Tiket sudah Live / Closed: object yang diinput langsung diterapkan ke <b>Latest Version</b>.'
        : 'Object berstatus <b>Pending</b> dan baru diterapkan ke <b>Latest Version</b> saat tiket berstatus Live / Closed.'}
        Lihat semua di menu <a href="#/object">🧩 Versioning Object</a>.</p>
      ${list.length ? `
      <div class="table-wrap">
        <table class="table table--compact obj-table">
          <thead><tr><th>No.</th><th>Program</th><th>Type</th><th>Library</th><th>Creation</th><th>Source</th><th>Previous Source</th><th>New / Mod</th><th>Object Description</th><th>Status</th><th></th></tr></thead>
          <tbody>${list.slice().reverse().map((c, i) => `
            <tr>
              <td>${i + 1}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.type)}</td><td>${esc(c.library)}</td>
              <td class="nowrap">${fmtStamp(c.createdDate, c.createdTime)}</td><td class="nowrap">${fmtStamp(c.sourceDate, c.sourceTime)}</td>
              <td class="nowrap muted">${fmtStamp(c.prevSourceDate, c.prevSourceTime) || '-'}</td>
              <td>${badge(c.changeType || '-', c.changeType === 'New' ? 'blue' : 'purple')}</td>
              <td>${esc(c.description || '')}</td>
              <td class="nowrap">${c.appliedAt ? `<span title="${esc(dateTimeLabel(c.appliedAt))}">${badge('Diterapkan', 'green')}</span>` : badge('Pending', 'amber')}</td>
              <td>${!c.appliedAt || auth.isAdmin() ? `<button class="btn btn--icon btn--ghost btn--sm" data-obj-del="${esc(c.id)}" title="Hapus">🗑️</button>` : ''}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>` : emptyState('🧩', 'Belum ada object', 'Copy tabel object dari Excel, lalu klik "Input object (paste)".')}
    </div>`;

  el.querySelector('[data-obj-add]').onclick = () => openPaste(p, redraw);
  el.querySelector('[data-obj-export]')?.addEventListener('click', () =>
    attempt(() => objects.exportChanges(list.slice().reverse(), `Object ${p.jiraNo || p.code} — ${p.title || ''}`, `Object-${(p.jiraNo || p.code).replace(/\W+/g, '-')}.xlsx`))
  );
  el.querySelector('[data-obj-apply]')?.addEventListener('click', async () => {
    const n = await attempt(() => objects.applyProject(p.id));
    if (n !== undefined) {
      toast(`${n} object diterapkan ke Latest Version`);
      redraw();
    }
  });
  el.querySelectorAll('[data-obj-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirmDialog('Hapus object ini dari tiket?', { okText: 'Hapus', danger: true }))) return;
      if (await attempt(() => objects.removeChange(b.dataset.objDel).then(() => true), 'Object dihapus')) redraw();
    })
  );
}

/** Modal paste tabel object → pratinjau + pengecekan → simpan. */
function openPaste(p, redraw) {
  let rows = [];
  const modal = openModal({
    title: `📋 Input object — ${p.jiraNo || p.code}`,
    wide: true,
    body: `
      <p class="muted small">Copy tabel (Excel / Word / email) lalu paste di bawah — boleh beserta judul kolom. Kolom:
        <b>${objects.TICKET_COLUMNS.join(' · ')}</b>. Tanggal <b>DD/MM/YY</b> atau DD/MM/YYYY, jam <b>HH:MM:SS</b>.</p>
      <textarea class="input mono" rows="7" data-paste placeholder="Paste tabel di sini…"></textarea>
      <div data-libmap class="mt"></div>
      <datalist id="pm-prod-libs">${objects.prodLibraries(p.clientId).map((l) => `<option value="${esc(l)}"></option>`).join('')}</datalist>
      <div data-preview class="mt"></div>
      <div class="form-actions">
        <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
        <button type="button" class="btn btn--primary" data-save disabled>💾 Simpan</button>
      </div>`,
  });
  const ta = modal.el.querySelector('[data-paste]');
  const prev = modal.el.querySelector('[data-preview]');
  const libBox = modal.el.querySelector('[data-libmap]');
  let parsed = [];
  let libMap = {}; // library tiket → library produksi (diisi saran, bisa diubah)
  const parse = () => {
    parsed = objects.parsePaste(ta.value);
    const sug = objects.suggestLibMap(p.clientId, parsed);
    libMap = Object.fromEntries(Object.entries(sug).map(([dev, x]) => [dev, x.prod]));
    libBox.innerHTML = !Object.keys(sug).length ? '' : `
      <div class="card card--soft small">
        <b>🔁 Library tiket → Library produksi</b> <span class="muted">— object disimpan & dicocokkan dengan Latest Version memakai library produksi</span>
        <div class="libmap">${Object.entries(sug).map(([dev, x]) => `
          <label class="libmap__row"><span class="mono">${esc(dev)}</span> →
            <input class="input input--sm mono" list="pm-prod-libs" data-lib="${esc(dev)}" value="${esc(x.prod)}" />
            <span class="muted">${esc(x.reason)}</span></label>`).join('')}</div>
      </div>`;
    libBox.querySelectorAll('[data-lib]').forEach((inp) =>
      inp.addEventListener('input', () => {
        libMap[inp.dataset.lib] = inp.value.trim().toUpperCase() || inp.dataset.lib;
        draw();
      })
    );
    draw();
  };
  const save = modal.el.querySelector('[data-save]');
  modal.el.querySelector('[data-cancel]').onclick = modal.close;
  const draw = () => {
    rows = objects.checkRows(p.id, objects.applyLibMap(parsed, libMap));
    const ok = rows.filter((r) => !r.errors.length);
    const warn = rows.filter((r) => r.warnings.length).length;
    save.disabled = !ok.length;
    save.textContent = `💾 Simpan ${ok.length} object`;
    prev.innerHTML = !rows.length ? '' : `
      <div class="row gap-sm small mb">
        ${badge(`${ok.length} valid`, 'green')} ${rows.length - ok.length ? badge(`${rows.length - ok.length} error — tidak disimpan`, 'red') : ''} ${warn ? badge(`${warn} perlu dicek`, 'amber') : ''}
      </div>
      <div class="table-wrap obj-preview">
        <table class="table table--compact">
          <thead><tr><th>No.</th><th>Program</th><th>Type</th><th>Library</th><th>Creation</th><th>Source</th><th>Previous Source</th><th>New / Mod</th><th>Description</th><th>Cek</th></tr></thead>
          <tbody>${rows.map((r) => `
            <tr class="${r.errors.length ? 'is-error' : r.warnings.length ? 'is-warn' : ''}">
              <td>${esc(r.no)}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.type)}</td><td>${esc(r.library)}${r.devLibrary && r.devLibrary !== r.library ? `<div class="muted small">tiket: ${esc(r.devLibrary)}</div>` : ''}</td>
              <td class="nowrap">${fmtStamp(r.createdDate, r.createdTime)}</td><td class="nowrap">${fmtStamp(r.sourceDate, r.sourceTime)}</td>
              <td class="nowrap">${fmtStamp(r.prevSourceDate, r.prevSourceTime) || '-'}</td><td>${esc(r.changeType)}</td><td>${esc(r.description)}</td>
              <td class="small">${[...r.errors.map((x) => `<div class="text-red">❌ ${esc(x)}</div>`), ...r.warnings.map((x) => `<div class="text-amber">⚠️ ${esc(x)}</div>`)].join('') || '<span class="text-green">✓</span>'}</td>
            </tr>`).join('')}</tbody>
        </table>
      </div>`;
  };
  ta.addEventListener('input', parse);
  setTimeout(() => ta.focus(), 50);
  save.onclick = async () => {
    const res = await attempt(() => objects.saveChanges(p.id, rows));
    if (!res) return;
    objects.rememberLibMap(p.clientId, Object.fromEntries(Object.entries(libMap).filter(([dev, prod]) => dev !== prod)));
    toast(`${res.saved} object disimpan${res.applied ? ` · ${res.applied} diterapkan ke Latest Version` : ' (Pending sampai tiket Live)'}`);
    modal.close();
    redraw();
  };
}

export { fmtDate };
export const ticketOf = (id) => projects.get(id);
