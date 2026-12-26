/**
 * Menu — Versioning Object (per client)
 *  - Latest Version : versi terakhir tiap object (+ perubahan tiket yang masih Pending)
 *  - Rekon Bulanan  : upload Excel semua object di server → bandingkan dengan Latest Version → Terapkan
 *  - History        : semua perubahan object dari tiket PRL/CR
 */
import * as objects from '../../service/object.service.js';
import * as clients from '../../service/client.service.js';
import * as projects from '../../service/project.service.js';
import * as auth from '../../service/auth.service.js';
import * as db from '../../service/database.service.js';
import { esc, pageHeader, options, emptyState, badge, toast, attempt, openModal, tabs, bindTabs, statCard } from '../../service/ui.service.js';
import { dateTimeLabel, number, today } from '../../service/format.service.js';

const KEY = 'pm.object';
const { fmtStamp, fmtDate } = objects;
const LIMIT = 300;

const jira = (id) => {
  const p = id ? projects.get(id) : null;
  return p ? `<a href="#/project/detail?id=${esc(p.id)}&tab=object">${esc(p.jiraNo || p.code)}</a>` : '<span class="muted">-</span>';
};

/** Modal riwayat satu object: versi sekarang + perubahan dari tiket + temuan rekon. */
function openObject(clientId, key) {
  const cur = objects.latestMap(clientId).get(key);
  const [library, name, type] = key.split('|');
  const ch = objects.changes({ clientId, key });
  const recs = objects
    .recons(clientId)
    .map((r) => ({ r, d: (r.details || []).find((x) => `${x.l}|${x.n}|${x.t}` === key) }))
    .filter((x) => x.d);
  openModal({
    title: `🧩 ${name} · ${type} · ${library}`,
    wide: true,
    body: `
      ${cur ? `<div class="card card--soft"><b>Latest Version</b> — ${esc(cur.description || '')}
        <div class="small muted">Creation ${fmtStamp(cur.createdDate, cur.createdTime) || '-'} · Source <b>${fmtStamp(cur.sourceDate, cur.sourceTime) || '-'}</b> · ${esc(cur.attribute || '')} · by ${esc(cur.createdBy || '-')} · tiket ${jira(cur.projectId)} · sumber ${cur.origin === 'ticket' ? 'tiket' : 'rekon'}</div></div>`
        : '<p class="muted">Belum ada di Latest Version.</p>'}
      <h4>Perubahan dari tiket (${ch.length})</h4>
      ${ch.length ? `<div class="table-wrap"><table class="table table--compact">
        <thead><tr><th>Input</th><th>Tiket</th><th>New / Mod</th><th>Previous Source</th><th>Source</th><th>Creation</th><th>Status</th></tr></thead>
        <tbody>${ch.map((c) => `<tr><td class="nowrap">${dateTimeLabel(c.createdAt)}</td><td>${jira(c.projectId)}</td><td>${esc(c.changeType)}</td>
          <td class="nowrap">${fmtStamp(c.prevSourceDate, c.prevSourceTime) || '-'}</td><td class="nowrap"><b>${fmtStamp(c.sourceDate, c.sourceTime)}</b></td>
          <td class="nowrap">${fmtStamp(c.createdDate, c.createdTime)}</td><td>${c.appliedAt ? badge('Diterapkan', 'green') : badge('Pending', 'amber')}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted small">Tidak ada.</p>'}
      <h4>Temuan rekon (${recs.length})</h4>
      ${recs.length ? `<ul class="small">${recs.map(({ r, d }) => {
        const s = objects.reconStatusOf(d.s);
        return `<li>${esc(r.period || '')} · ${s.icon} ${esc(s.label)}${d.e ? ` · Excel source ${fmtStamp(d.e[2], d.e[3]) || '-'}` : ''}${d.c ? ` · sebelumnya ${fmtStamp(d.c[2], d.c[3]) || '-'}` : ''}</li>`;
      }).join('')}</ul>` : '<p class="muted small">Tidak ada (semua rekon: sama).</p>'}`,
  });
}

/* ---------- Tab Latest Version ---------- */

function tabLatest(el, f, save) {
  const all = objects.latest(f.clientId).sort((a, b) => a.library.localeCompare(b.library) || a.name.localeCompare(b.name) || a.type.localeCompare(b.type));
  const pend = objects.pendingChanges(f.clientId);
  const pendKeys = new Map();
  pend.forEach((c) => pendKeys.set(objects.keyOf(c), [...(pendKeys.get(objects.keyOf(c)) || []), c]));
  const last = objects.recons(f.clientId)[0];
  const types = [...new Set(all.map((o) => o.type))].sort();
  const libs = [...new Set(all.map((o) => o.library))].sort();
  const q = (f.q || '').trim().toLowerCase();
  const rows = all.filter(
    (o) => (!f.type || o.type === f.type) && (!f.library || o.library === f.library) && (!q || [o.name, o.library, o.description, o.attribute, o.createdBy].some((x) => String(x || '').toLowerCase().includes(q)))
  );
  const shown = f.all ? rows : rows.slice(0, LIMIT);
  const pendTickets = [...new Set(pend.map((c) => c.projectId))].map((id) => projects.get(id)).filter(Boolean);
  el.innerHTML = `
    <div class="stats stats--sm">
      ${statCard({ label: 'Total object', value: number(all.length), tone: 'blue', icon: '🧩' })}
      ${statCard({ label: 'Pending (tiket belum Live)', value: number(pend.length), hint: pendTickets.length ? `${pendTickets.length} tiket` : '', tone: pend.length ? 'amber' : 'green', icon: '⏳' })}
      ${statCard({ label: 'Rekon terakhir', value: last ? esc(last.period || '-') : '-', hint: last ? `${dateTimeLabel(last.createdAt)}${last.appliedAt ? ' · diterapkan' : ' · belum diterapkan'}` : 'Belum pernah', tone: 'teal', icon: '🗂️' })}
      ${statCard({ label: 'Berubah tanpa tiket', value: last ? number(last.summary?.untracked || 0) : '-', hint: 'di rekon terakhir', tone: last?.summary?.untracked ? 'red' : 'green', icon: '🔴' })}
    </div>
    ${pendTickets.length ? `<div class="card card--soft small">⏳ <b>Pending</b> — diterapkan otomatis saat tiket Live / Closed: ${pendTickets.map((p) => `${jira(p.id)} <span class="muted">(${esc(p.status)}, ${pend.filter((c) => c.projectId === p.id).length} object)</span>`).join(' · ')}</div>` : ''}
    <div class="card">
      <div class="meeting-bar">
        <label class="field meeting-search"><span>Cari</span><input class="input input--sm" data-lf="q" value="${esc(f.q || '')}" placeholder="Nama object, library, deskripsi, user…" /></label>
        <label class="field"><span>Type</span><select class="input input--sm" data-lf="type">${options(types, f.type, { empty: 'Semua' })}</select></label>
        <label class="field"><span>Library</span><select class="input input--sm" data-lf="library">${options(libs, f.library, { empty: 'Semua' })}</select></label>
        <div class="field"><span>&nbsp;</span><button class="btn btn--ghost btn--sm" data-export ${rows.length ? '' : 'disabled'}>⬇️ Excel (${number(rows.length)})</button></div>
      </div>
      ${!all.length ? emptyState('🧩', 'Latest Version masih kosong', 'Mulai dengan upload Excel di tab "Rekon Bulanan" — upload pertama menjadi data awal.')
      : `<div class="table-wrap">
        <table class="table table--compact table--hover obj-table">
          <thead><tr><th>Library</th><th>Nama Object</th><th>Type</th><th>Attribute</th><th>Text Description</th><th>Creation</th><th>Source</th><th>Created by</th><th>Tiket terakhir</th></tr></thead>
          <tbody>${shown.map((o) => {
            const pk = pendKeys.get(objects.keyOf(o));
            return `<tr data-key="${esc(objects.keyOf(o))}" class="clickable">
              <td>${esc(o.library)}</td><td><b>${esc(o.name)}</b>${pk ? ` <span title="Ada perubahan pending">${badge('⏳ pending', 'amber')}</span>` : ''}</td><td>${esc(o.type)}</td><td>${esc(o.attribute || '')}</td>
              <td>${esc(o.description || '')}</td><td class="nowrap">${fmtStamp(o.createdDate, o.createdTime)}</td><td class="nowrap"><b>${fmtStamp(o.sourceDate, o.sourceTime)}</b></td>
              <td>${esc(o.createdBy || '')}</td><td>${jira(o.projectId)}</td></tr>`;
          }).join('')}</tbody>
        </table>
      </div>
      ${rows.length > shown.length ? `<p class="small muted">Menampilkan ${number(shown.length)} dari ${number(rows.length)} · <button type="button" class="btn-link" data-all>tampilkan semua</button></p>` : ''}`}
    </div>`;
  el.querySelectorAll('[data-lf]').forEach((inp) =>
    inp.addEventListener(inp.tagName === 'INPUT' ? 'input' : 'change', () => {
      f[inp.dataset.lf] = inp.value;
      f.all = false;
      save();
      tabLatest(el, f, save);
      if (inp.tagName === 'INPUT') {
        const n = el.querySelector('[data-lf="q"]');
        n.focus();
        n.setSelectionRange(n.value.length, n.value.length);
      }
    })
  );
  el.querySelector('[data-all]')?.addEventListener('click', () => ((f.all = true), tabLatest(el, f, save)));
  el.querySelector('[data-export]')?.addEventListener('click', () => attempt(() => objects.exportLatest(f.clientId, rows, clients.nameOf(f.clientId))));
  el.querySelectorAll('tr[data-key]').forEach((tr) => tr.addEventListener('click', (e) => !e.target.closest('a') && openObject(f.clientId, tr.dataset.key)));
}

/* ---------- Tab Rekon ---------- */

let lastResult = null; // { clientId, reconId, result, fileName, period }

function reconView(el, f, { result, recon, live }) {
  const filter = f.reconStatus ?? '';
  const sum = result.summary;
  const rows = result.rows.filter((r) => (filter ? r.status === filter : r.status !== 'same'));
  const shown = rows.slice(0, f.reconAll ? rows.length : LIMIT);
  return `
    <div class="card">
      <div class="card__head">
        <h3>Hasil rekon ${esc(recon.period || '')} <span class="muted small">${esc(recon.fileName || '')} · ${number(sum.total || 0)} object di Excel · ${dateTimeLabel(recon.createdAt)}</span></h3>
        <div class="row gap-sm">
          <button class="btn btn--ghost btn--sm" data-rexport>⬇️ Excel hasil</button>
          ${recon.appliedAt ? badge(`Diterapkan ${dateTimeLabel(recon.appliedAt)}`, 'green') : live ? '<button class="btn btn--primary btn--sm" data-rapply>⤴️ Terapkan ke Latest Version</button>' : badge('Belum diterapkan', 'gray')}
        </div>
      </div>
      ${sum.baseline ? '<p class="card card--soft small">🌱 <b>Upload pertama</b> untuk client ini — semua object menjadi <b>data awal</b> Latest Version setelah diterapkan.</p>' : ''}
      ${!recon.appliedAt && live && sum.missing ? '<label class="check small"><input type="checkbox" data-rmissing /> Hapus juga object yang <b>tidak ada di Excel</b> dari Latest Version</label>' : ''}
      ${!live && !sum.baseline ? '<p class="muted small">Detail tersimpan hanya baris yang tidak "Sama".</p>' : ''}
      <div class="sug-chips">
        <button class="chip ${filter === '' ? 'chip--on' : ''}" data-rs="">Semua selain Sama <b>${number((sum.total || 0) + (sum.missing || 0) - (sum.same || 0))}</b></button>
        ${objects.RECON_STATUS.map((s) => `<button class="chip ${filter === s.key ? 'chip--on' : ''}" data-rs="${s.key}">${s.icon} ${esc(s.label)} <b>${number(sum[s.key] || 0)}</b></button>`).join('')}
      </div>
      ${sum.newTracked ? `<p class="small muted">🆕 ${number(sum.newTracked)} object baru tercatat di tiket.</p>` : ''}
      ${rows.length ? `<div class="table-wrap">
        <table class="table table--compact obj-table">
          <thead><tr><th>Hasil</th><th>Library</th><th>Nama Object</th><th>Type</th><th>Text Description</th><th>Excel: Creation</th><th>Excel: Source</th><th>Latest: Source</th><th>Created by</th><th>Tiket</th></tr></thead>
          <tbody>${shown.map((r) => {
            const s = objects.reconStatusOf(r.status);
            return `<tr class="${r.status === 'untracked' ? 'is-error' : ''}"><td class="nowrap">${s.icon} ${esc(s.label)}</td><td>${esc(r.library)}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.type)}</td>
              <td>${esc(r.description || '')}</td><td class="nowrap">${fmtStamp(r.createdDate, r.createdTime) || '-'}</td><td class="nowrap"><b>${fmtStamp(r.sourceDate, r.sourceTime) || '-'}</b></td>
              <td class="nowrap muted">${r.cur ? fmtStamp(r.cur.sourceDate, r.cur.sourceTime) || '-' : '-'}</td><td>${esc(r.createdBy || '')}</td><td>${jira(r.ticket?.projectId)}</td></tr>`;
          }).join('')}</tbody>
        </table></div>
        ${rows.length > shown.length ? `<p class="small muted">Menampilkan ${number(shown.length)} dari ${number(rows.length)} · <a href="javascript:void 0" data-rall>tampilkan semua</a></p>` : ''}`
      : `<p class="muted small">${filter === 'same' && !live ? 'Detail baris "Sama" tidak disimpan.' : 'Tidak ada baris.'}</p>`}
    </div>`;
}

function tabRecon(el, f, save) {
  const list = objects.recons(f.clientId);
  const can = auth.canClient(f.clientId);
  const month = today().slice(0, 7);
  const viewing = f.reconId ? list.find((r) => r.id === f.reconId) : null;
  if (viewing?._lite) {
    // detail rekon diambil saat dibuka
    el.innerHTML = '<div class="card"><p class="muted">⏳ Memuat detail rekon…</p></div>';
    objects.reconDetails(viewing).then(() => el.isConnected && tabRecon(el, f, save)).catch((err) => (el.innerHTML = `<div class="card text-red">⚠️ ${esc(err.message)}</div>`));
    return;
  }
  const live = lastResult && lastResult.clientId === f.clientId && viewing && lastResult.reconId === viewing.id;
  const result = viewing ? (live ? lastResult.result : { summary: viewing.summary || {}, rows: (viewing.details || []).map(objects.expand) }) : null;
  el.innerHTML = `
    <div class="card">
      <div class="card__head"><h3>⬆️ Upload rekon bulanan</h3><button class="btn btn--ghost btn--sm" data-tpl>⬇️ Unduh template</button></div>
      <p class="muted small">Isi Excel dengan <b>semua object</b> di server client ini. Format: Source Date <b>YYMMDD</b>, Source Time <b>HHMMSS</b>, Creation Date <b>MMDDYY</b>, Creation Time <b>HHMMSS</b>.</p>
      <div class="meeting-bar">
        <label class="field"><span>Bulan rekon</span><input class="input input--sm" type="month" data-period value="${esc(f.period || month)}" /></label>
        <label class="field"><span>File Excel</span><input class="input input--sm" type="file" accept=".xlsx,.xls,.csv" data-file ${can ? '' : 'disabled'} /></label>
        <div class="field"><span>&nbsp;</span><button class="btn btn--primary btn--sm" data-run ${can ? '' : 'disabled'}>🔍 Proses rekon</button></div>
      </div>
      <div data-rmsg></div>
    </div>
    <div data-rview>${viewing ? reconView(el, f, { result, recon: viewing, live }) : ''}</div>
    <div class="card">
      <div class="card__head"><h3>🗂️ Riwayat rekon</h3></div>
      ${list.length ? `<div class="table-wrap"><table class="table table--compact table--hover">
        <thead><tr><th>Bulan</th><th>File</th><th>Upload</th><th>Oleh</th><th class="num">Object</th><th class="num">🟢</th><th class="num">🔴</th><th class="num">🆕</th><th class="num">⚠️</th><th>Status</th></tr></thead>
        <tbody>${list.map((r) => `<tr class="clickable ${r.id === f.reconId ? 'is-active' : ''}" data-rid="${esc(r.id)}">
          <td><b>${esc(r.period || '-')}</b></td><td>${esc(r.fileName || '')}</td><td class="nowrap">${dateTimeLabel(r.createdAt)}</td><td>${esc(r.byEmail || '')}</td>
          <td class="num">${number(r.summary?.total || 0)}</td><td class="num">${number(r.summary?.tracked || 0)}</td><td class="num ${r.summary?.untracked ? 'text-red' : ''}">${number(r.summary?.untracked || 0)}</td>
          <td class="num">${number(r.summary?.new || 0)}</td><td class="num">${number(r.summary?.missing || 0)}</td>
          <td>${r.appliedAt ? badge('Diterapkan', 'green') : badge('Belum diterapkan', 'gray')}${r.summary?.baseline ? ' ' + badge('Data awal', 'blue') : ''}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="muted small">Belum ada rekon.</p>'}
    </div>`;

  const redraw = () => tabRecon(el, f, save);
  el.querySelector('[data-tpl]').onclick = () => attempt(() => objects.downloadTemplate());
  el.querySelector('[data-period]').addEventListener('change', (e) => ((f.period = e.target.value), save()));
  el.querySelector('[data-run]').onclick = async () => {
    const file = el.querySelector('[data-file]').files[0];
    const msg = el.querySelector('[data-rmsg]');
    if (!file) return toast('Pilih file Excel dulu', 'error');
    msg.innerHTML = '<p class="muted small">⏳ Membaca file…</p>';
    const read = await attempt(() => objects.readRecon(file));
    if (!read) return (msg.innerHTML = '');
    if (!read.rows.length) return (msg.innerHTML = '<p class="text-red small">File tidak berisi object.</p>');
    if (read.errors.length) {
      msg.innerHTML = `<div class="card card--soft small text-red"><b>${read.errors.length} isian tidak valid</b> — perbaiki file lalu upload ulang:<ul>${read.errors.slice(0, 15).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${read.errors.length > 15 ? `… dan ${read.errors.length - 15} lainnya` : ''}</div>`;
      return;
    }
    const result = objects.reconcile(f.clientId, read.rows);
    const period = el.querySelector('[data-period]').value || month;
    const recon = await attempt(() => objects.saveRecon(f.clientId, { period, fileName: file.name }, result));
    if (!recon) return (msg.innerHTML = '');
    lastResult = { clientId: f.clientId, reconId: recon.id, result };
    Object.assign(f, { reconId: recon.id, reconStatus: '', reconAll: false, period });
    save();
    toast(`Rekon ${period}: ${number(read.rows.length)} object diproses`);
    redraw();
  };
  el.querySelectorAll('[data-rid]').forEach((tr) => tr.addEventListener('click', () => {
    Object.assign(f, { reconId: tr.dataset.rid, reconStatus: '', reconAll: false });
    save();
    redraw();
  }));
  el.querySelectorAll('[data-rs]').forEach((b) => (b.onclick = () => ((f.reconStatus = b.dataset.rs), (f.reconAll = false), save(), redraw())));
  el.querySelector('[data-rall]')?.addEventListener('click', () => ((f.reconAll = true), redraw()));
  el.querySelector('[data-rexport]')?.addEventListener('click', () =>
    attempt(() => objects.exportRecon(result.rows.filter((r) => r.status !== 'same'), `Rekon Object ${clients.nameOf(f.clientId)} — ${viewing.period}`, `Rekon-Object-${clients.nameOf(f.clientId).replace(/\W+/g, '-')}-${viewing.period}.xlsx`))
  );
  el.querySelector('[data-rapply]')?.addEventListener('click', async (e) => {
    const removeMissing = el.querySelector('[data-rmissing]')?.checked || false;
    e.target.disabled = true;
    e.target.textContent = '⏳ Menerapkan…';
    const res = await attempt(() => objects.applyRecon(viewing.id, f.clientId, lastResult.result, { removeMissing }));
    if (res) toast(`Latest Version diperbarui: ${number(res.updated)} object${res.removed ? ` · ${number(res.removed)} dihapus` : ''}`);
    redraw();
  });
}

/* ---------- Tab History ---------- */

function tabHistory(el, f, save) {
  const q = (f.hq || '').trim().toLowerCase();
  const all = objects.changes({ clientId: f.clientId });
  const rows = all.filter((c) => {
    const d = c.createdAt.slice(0, 10);
    if (f.hfrom && d < f.hfrom) return false;
    if (f.hto && d > f.hto) return false;
    if (f.hstatus === 'pending' && c.appliedAt) return false;
    if (f.hstatus === 'applied' && !c.appliedAt) return false;
    const p = projects.get(c.projectId);
    return !q || [c.name, c.library, c.type, c.description, p?.jiraNo, p?.code, p?.title].some((x) => String(x || '').toLowerCase().includes(q));
  });
  const shown = f.hall ? rows : rows.slice(0, LIMIT);
  el.innerHTML = `
    <div class="card">
      <div class="meeting-bar">
        <label class="field meeting-search"><span>Cari</span><input class="input input--sm" data-hf="hq" value="${esc(f.hq || '')}" placeholder="Object, library, No Jira, judul tiket…" /></label>
        <label class="field"><span>Input dari</span><input class="input input--sm" type="date" data-hf="hfrom" value="${esc(f.hfrom || '')}" /></label>
        <label class="field"><span>s/d</span><input class="input input--sm" type="date" data-hf="hto" value="${esc(f.hto || '')}" /></label>
        <label class="field"><span>Status</span><select class="input input--sm" data-hf="hstatus">${options([{ k: '', l: 'Semua' }, { k: 'pending', l: 'Pending' }, { k: 'applied', l: 'Diterapkan' }], f.hstatus || '', { valueKey: 'k', labelKey: 'l' })}</select></label>
        <div class="field"><span>&nbsp;</span><button class="btn btn--ghost btn--sm" data-hexport ${rows.length ? '' : 'disabled'}>⬇️ Excel (${number(rows.length)})</button></div>
      </div>
      ${rows.length ? `<div class="table-wrap">
        <table class="table table--compact table--hover obj-table">
          <thead><tr><th>Input</th><th>Tiket</th><th>Program</th><th>Type</th><th>Library</th><th>New / Mod</th><th>Previous Source</th><th>Source</th><th>Creation</th><th>Object Description</th><th>Status</th></tr></thead>
          <tbody>${shown.map((c) => `<tr data-key="${esc(objects.keyOf(c))}" class="clickable">
            <td class="nowrap">${dateTimeLabel(c.createdAt)}</td><td>${jira(c.projectId)}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.type)}</td><td>${esc(c.library)}</td>
            <td>${badge(c.changeType || '-', c.changeType === 'New' ? 'blue' : 'purple')}</td><td class="nowrap muted">${fmtStamp(c.prevSourceDate, c.prevSourceTime) || '-'}</td>
            <td class="nowrap"><b>${fmtStamp(c.sourceDate, c.sourceTime)}</b></td><td class="nowrap">${fmtStamp(c.createdDate, c.createdTime)}</td><td>${esc(c.description || '')}</td>
            <td>${c.appliedAt ? badge('Diterapkan', 'green') : badge('Pending', 'amber')}</td></tr>`).join('')}</tbody>
        </table></div>
        ${rows.length > shown.length ? `<p class="small muted">Menampilkan ${number(shown.length)} dari ${number(rows.length)} · <a href="javascript:void 0" data-hall>tampilkan semua</a></p>` : ''}`
      : emptyState('🕘', 'Belum ada perubahan object', 'Input object lewat tab "🧩 Object" di detail PRL/CR.')}
    </div>`;
  el.querySelectorAll('[data-hf]').forEach((inp) =>
    inp.addEventListener(inp.dataset.hf === 'hq' ? 'input' : 'change', () => {
      f[inp.dataset.hf] = inp.value;
      f.hall = false;
      save();
      tabHistory(el, f, save);
      if (inp.dataset.hf === 'hq') {
        const n = el.querySelector('[data-hf="hq"]');
        n.focus();
        n.setSelectionRange(n.value.length, n.value.length);
      }
    })
  );
  el.querySelector('[data-hall]')?.addEventListener('click', () => ((f.hall = true), tabHistory(el, f, save)));
  el.querySelector('[data-hexport]')?.addEventListener('click', () =>
    attempt(() => objects.exportChanges(rows, `History perubahan object — ${clients.nameOf(f.clientId)}`, `History-Object-${clients.nameOf(f.clientId).replace(/\W+/g, '-')}.xlsx`))
  );
  el.querySelectorAll('tr[data-key]').forEach((tr) => tr.addEventListener('click', (e) => !e.target.closest('a') && openObject(f.clientId, tr.dataset.key)));
}

/* ---------- Halaman ---------- */

const TABS = [
  ['latest', '🧩 Latest Version'],
  ['recon', '🗂️ Rekon Bulanan'],
  ['history', '🕘 History Perubahan'],
];

export default {
  path: '/object',
  watch: ['objects', 'objectChanges', 'objectRecons', 'projects', 'clients', 'members'],
  title: 'Versioning Object',
  autoRefresh: false,
  render(el) {
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    } catch { /* abaikan */ }
    const clientList = clients.list().filter((c) => auth.canClient(c.id));
    const f = { tab: 'latest', ...saved };
    if (!clientList.some((c) => c.id === f.clientId)) f.clientId = clientList[0]?.id || '';
    const save = () => sessionStorage.setItem(KEY, JSON.stringify({ ...f, reconAll: false, all: false, hall: false }));

    const missing = db.missingTables.has('pm_objects');
    el.innerHTML = `
      ${pageHeader({ title: 'Versioning Object', subtitle: 'Versi terakhir object per client, rekon bulanan & history perubahan dari PRL/CR', icon: '🧩' })}
      <div data-missing>${missing ? '<div class="card card--soft text-red">⚠️ Tabel Versioning Object belum ada di database — jalankan migrasi <b>018_object_versioning.sql</b> di Supabase.</div>' : ''}</div>
      ${!clientList.length ? emptyState('🏦', 'Belum ada client yang Anda handle') : `
      <div class="card meeting-bar">
        <label class="field"><span>Client</span><select class="input input--sm" data-client data-search>${options(clientList, f.clientId, { valueKey: 'id', labelKey: 'name' })}</select></label>
      </div>
      ${tabs(TABS, f.tab)}
      <div data-body></div>`}`;
    if (!clientList.length) return;
    const body = el.querySelector('[data-body]');
    const show = (t) => {
      f.tab = t;
      save();
      if (!objects.isLoaded(f.clientId)) {
        body.innerHTML = '<div class="card"><p class="muted" data-progress>⏳ Memuat data object…</p></div>';
        const cid = f.clientId;
        const prog = (n) => {
          const x = body.querySelector('[data-progress]');
          if (x && f.clientId === cid) x.textContent = `⏳ Memuat data object… ${number(n)} object`;
        };
        objects.load(cid, prog).then(() => {
          if (!body.isConnected || f.clientId !== cid || !objects.isLoaded(cid)) return;
          if (db.missingTables.has('pm_objects')) el.querySelector('[data-missing]').innerHTML = '<div class="card card--soft text-red">⚠️ Tabel Versioning Object belum ada di database — jalankan migrasi <b>018_object_versioning.sql</b> di Supabase.</div>';
          show(f.tab);
        }).catch((err) => (body.innerHTML = `<div class="card text-red">⚠️ Gagal memuat data object: ${esc(err.message || String(err))} <button class="btn btn--ghost btn--sm" data-retry>↻ Coba lagi</button></div>`, body.querySelector('[data-retry]').onclick = () => show(f.tab)));
        return;
      }
      if (t === 'latest') tabLatest(body, f, save);
      if (t === 'recon') tabRecon(body, f, save);
      if (t === 'history') tabHistory(body, f, save);
    };
    bindTabs(el, show);
    el.querySelector('[data-client]').addEventListener('change', (e) => {
      Object.assign(f, { clientId: e.target.value, type: '', library: '', reconId: '', reconStatus: '' });
      show(f.tab);
    });
    show(f.tab);
  },
};
