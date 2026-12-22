/**
 * Detail Project — tab Data Project, Mandays (rincian & revisi nego), Timeline, Member Assignment, History Update.
 */
import { tabObjects } from '../object/object-tab.js';
import * as projects from '../../service/project.service.js';
import * as clients from '../../service/client.service.js';
import * as master from '../../service/master.service.js';
import * as activities from '../../service/activity.service.js';
import * as members from '../../service/member.service.js';
import { esc, pageHeader, tabs, bindTabs, badge, emptyState, options, toast, attempt, progressBar, openModal, confirmDialog } from '../../service/ui.service.js';
import { rupiah, number, md, dateLabel, dateTimeLabel, daysUntil, diffDays, today } from '../../service/format.service.js';
import { openProjectForm } from './project-form.js';
import { jiraLink, priorityBadge } from '../shared/project-table.js';
import * as sla from '../../service/sla.service.js';
import * as sdlc from '../../service/sdlc.service.js';
import * as mandays from '../../service/mandays.service.js';
import * as auth from '../../service/auth.service.js';
import { openActivityForm } from '../activity/activity-form.js';
import { ganttChart, autoRange } from '../shared/gantt.js';
import * as holdSvc from '../../service/hold.service.js';
import * as store from '../../service/store.service.js';
import { timelineImage } from '../shared/timeline-image.js';

const TABS = [
  ['data', '📄 Data Project'],
  ['mandays', '💰 Mandays'],
  ['timeline', '🗓️ Timeline'],
  ['members', '👥 Member Assignment'],
  ['history', '🕘 History Update'],
  ['object', '🧩 Object'],
];

const dl = (rows) => `<dl class="dl">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v || '<span class="muted">-</span>'}</dd>`).join('')}</dl>`;

/* ---------- Tab: Data Project ---------- */

function tabData(p) {
  const F = projects.FIELDS;
  const c = clients.get(p.clientId);
  const margin = p.revenue ? Math.round((p.grossProfit / p.revenue) * 100) : 0;
  return `
    <div class="grid grid--3">
      <section class="card">
        <h3>Identitas</h3>
        ${dl([
          [F.code, `<b>${esc(p.code)}</b>`],
          [F.systemId, esc(p.systemId)],
          [F.title, esc(p.title)],
          [F.type, esc(p.type)],
          [F.clientId, c ? `<a href="#/client/detail?id=${esc(c.id)}">${esc(c.code)} — ${esc(c.name)}</a>` : '-'],
          [F.module, esc(p.module)],
          [F.jiraNo, jiraLink(p)],
          [F.crNo, esc(p.crNo)],
          [F.date, dateLabel(p.date)],
        ])}
      </section>
      <section class="card">
        <h3>Biaya</h3>
        ${master.isNoCost(p.type) ? `<p class="muted small">Tipe ${esc(p.type)} tidak memerlukan Mandays, Price TCV, Revenue, Gross Profit & BAST.</p>` : ''}
        ${master.isNoCost(p.type) ? '' : dl([
          [F.costType, p.costType ? badge(p.costType, master.costTone(p.costType)) : ''],
          [F.mandays, md(p.mandays)],
          [F.priceTcv, rupiah(p.priceTcv)],
          [F.revenue, rupiah(p.revenue)],
          ['Biaya mandays internal', rupiah((Number(p.mandays) || 0) * (Number(master.finance().costPerMandays) || 0))],
          [F.entertainCost, `${rupiah(p.entertainCost)} <small class="muted">(di luar scope project)</small>`],
          [F.overheadCost, rupiah(p.overheadCost)],
          [F.grossProfit, `<span class="${p.grossProfit < 0 ? 'text-red' : 'text-green'}">${rupiah(p.grossProfit)}</span>${p.revenue ? ` <small class="muted">(${margin}%)</small>` : ''}`],
          ['Harga client / MD', rupiah(c?.pricePerMandays)],
        ])}
      </section>
      <section class="card">
        <h3>PIC & Status</h3>
        ${dl([
          [F.status, badge(p.status || '-', master.statusOf(p.status).tone)],
          [F.picBank, esc(p.picBank)],
          [F.picMlpt, esc(p.picMlpt)],
          [F.target, p.target ? `${dateLabel(p.target)}${!master.isClosed(p.status) && daysUntil(p.target) < 0 ? ' <span class="badge tone-red">lewat target</span>' : ''}` : ''],
          [F.bast, esc(p.bast)],
          [F.bastDate, p.bastDate ? dateLabel(p.bastDate) : ''],
        ])}
      </section>
    </div>
    ${sla.applies(p) ? (() => {
      const st = sla.status(p);
      const r = p.priority ? sla.rule(p.clientId, p.priority) : null;
      const row = (label, due, done, s, rr) => `<tr><td><b>${label}</b></td><td>${rr ? sla.ruleLabel(rr) : '-'}</td><td>${due ? dateTimeLabel(due) : '-'}</td><td>${done ? dateTimeLabel(done) : '-'}</td><td>${badge(s.label, s.tone)}</td></tr>`;
      return `
    <section class="card">
      <div class="card__head"><h3>🚨 Prioritas & SLA</h3><span>${priorityBadge(p)} <span class="muted small">lapor ${p.reportedAt ? dateTimeLabel(p.reportedAt) : '-'}</span></span></div>
      ${p.priority ? `<table class="table table--compact">
        <thead><tr><th>SLA</th><th>Ketentuan</th><th>Batas</th><th>Selesai</th><th>Status</th></tr></thead>
        <tbody>${row('Solusi Sementara', p.slaTempDue, p.tempDoneAt, st.temp, r?.temp)}${row('Solusi Permanen', p.slaPermDue, p.permDoneAt, st.perm, r?.perm)}</tbody>
      </table>` : '<p class="muted small">Prioritas belum diisi — edit project untuk menghitung SLA.</p>'}
    </section>`;
    })() : ''}
    <section class="card">
      ${dl([
        [F.remark, esc(p.remark)],
        [F.notes, esc(p.notes).replace(/\n/g, '<br>')],
        ['Dibuat', `${dateTimeLabel(p.createdAt)} ${p.createdBy ? 'oleh ' + esc(p.createdBy) : ''}`],
        ['Update terakhir', dateTimeLabel(p.updatedAt)],
      ])}
    </section>`;
}

/* ---------- Tab: Timeline ---------- */

function milestones(p) {
  const points = [
    ['Date', p.date],
    ['Start', p.startDate],
    ['Target', p.target],
    ['Selesai', p.endDate],
    ['BAST', p.bastDate],
  ].filter(([, d]) => d);
  if (points.length < 2) return '<p class="muted small">Isi tanggal Start & Target project untuk melihat milestone.</p>';
  const all = [...points.map(([, d]) => d), today()].sort();
  const from = all[0];
  const span = Math.max(diffDays(from, all[all.length - 1]), 1);
  const pos = (d) => (diffDays(from, d) / span) * 100;
  const planned = p.startDate && p.target ? `<div class="ms__plan" style="left:${pos(p.startDate)}%;width:${pos(p.target) - pos(p.startDate)}%"></div>` : '';
  return `
    <div class="ms">
      <div class="ms__line"></div>
      ${planned}
      <div class="ms__today" style="left:${pos(today())}%"><span>Hari ini</span></div>
      ${points.map(([l, d], i) => `<div class="ms__point ${i % 2 ? 'ms__point--down' : ''}" style="left:${pos(d)}%"><i></i><b>${l}</b><small>${dateLabel(d)}</small></div>`).join('')}
    </div>`;
}

/** Kartu tahapan SDLC (CR / PRL) — stepper + tombol generate timeline. */
function sdlcCard(p) {
  const cat = sdlc.category(p);
  const meta = sdlc.CATEGORIES.find((c) => c.key === cat);
  const rows = sdlc.progress(p);
  const has = rows.some((r) => r.activity);
  const last = rows.filter((r) => r.activity).pop()?.activity;
  const lateEnd = has && p.target && last?.planEnd > p.target;
  const doneN = rows.filter((r) => r.done).length;
  return `
    <section class="card">
      <div class="card__head">
        <h3>${meta.icon} Tahapan SDLC ${esc(meta.label)}${sdlc.hasCustom(p.clientId, cat) ? ` <span class="badge tone-purple" title="Memakai step SDLC khusus client (Setting SDLC)">khusus ${esc(clients.get(p.clientId)?.code || 'client')}</span>` : ''} <span class="muted small">${has ? `${doneN}/${rows.length} step selesai` : `${rows.length} step`}</span></h3>
        <div class="row gap-sm">
          ${has
            ? `<button class="btn btn--ghost btn--sm" data-sdlc="sync" title="Tambah step baru / sesuaikan nama step tanpa mengubah jadwal">↻ Sinkron step</button>
               <button class="btn btn--ghost btn--sm" data-sdlc="reset" title="Geser rencana step berikutnya mengikuti realisasi step yang sudah selesai / berjalan">📅 Hitung ulang dari realisasi</button>`
            : '<button class="btn btn--primary btn--sm" data-sdlc="create">⚙️ Buat timeline SDLC</button>'}
        </div>
      </div>
      ${cat === 'PRL' ? `<div class="row gap-sm temp-toggle"><span class="small"><b>Solusi sementara:</b></span>
        <div class="chips"><button class="chip ${sla.noTempSolution(p) ? '' : 'chip--on'}" data-temp-sol="">Ada</button><button class="chip ${sla.noTempSolution(p) ? 'chip--on' : ''}" data-temp-sol="Tidak">Tidak ada</button></div>
        <span class="muted small">${sla.noTempSolution(p) ? 'Langsung solusi permanen — step & SLA solusi sementara tidak dipakai.' : 'Step & SLA solusi sementara dipakai.'}</span></div>` : ''}
      <ol class="sdlc-steps">
        ${rows
          .map((r) => {
            const a = r.activity;
            const st = r.done ? 'done' : r.late ? 'late' : r.current ? 'current' : a ? (a.status === 'backlog' ? 'backlog' : 'todo') : 'none';
            return `<li class="sdlc-step is-${st}" ${a ? `data-open-step="${esc(a.id)}"` : ''} title="${esc(r.team ? 'Tim ' + r.team : '')}">
              <span class="sdlc-step__no">${r.done ? '✓' : r.index}</span>
              <b>${esc(r.name)}</b>
              <small>${a ? `${dateLabel(a.planStart)} – ${dateLabel(a.planEnd)}` : `${r.days} hari kerja`}</small>
              ${a ? `<small>${r.done ? `Selesai ${a.actualEnd ? dateLabel(a.actualEnd) : ''}` : `${esc(master.activityStatus(a.status).label)} · ${a.progress || 0}% · ${esc(members.nameOf(a.memberId))}`}</small>` : ''}
            </li>`;
          })
          .join('')}
      </ol>
      ${has ? '' : `<p class="muted small">Step diatur di menu Setting SDLC (umum / khusus client). Timeline dibuat berurutan mulai ${p.startDate ? 'Start project' : cat === 'PRL' ? 'Waktu Lapor / Date' : 'Date project'}; tiap step jadi activity (Gantt, Kanban, reminder).</p>`}
      ${durationNote(p)}
      ${lateEnd ? `<p class="alert alert--warn small">⚠️ Step terakhir selesai ${dateLabel(last.planEnd)}, melewati Target project ${dateLabel(p.target)}.</p>` : ''}
    </section>`;
}

/** Keterangan sumber durasi timeline (mandays / SLA). */
function durationNote(p) {
  const src = sdlc.durationSource(p);
  if (src === 'mandays') {
    const cur = mandays.current(p);
    const d = (k) => mandays.daysFromMandays(cur.md[k]);
    return `<p class="muted small">💰 Durasi <b>Development ${d('dev') || '-'}</b>, <b>SIT ${d('sit') || '-'}</b> & <b>UAT ${d('uat') || '-'}</b> hari kerja mengikuti mandays <i>${esc(cur.label)}</i> (tab Mandays). Ubah mandays lalu tekan <i>Hitung ulang dari realisasi</i> untuk menerapkan.</p>`;
  }
  if (src === 'sla') {
    const g = sdlc.slaGroups(p);
    return `<p class="muted small">⏱️ Durasi step menyesuaikan SLA: ${g.map((x) => `step s/d <b>${esc(sdlc.stepsFor(p)[x.to].name)}</b> selesai ≤ ${dateLabel(x.due)} (${x.kind})`).join(' · ')}.</p>`;
  }
  if (sdlc.category(p) === 'CR' && !master.isNoCost(p.type)) return '<p class="muted small">💡 Isi rincian mandays di tab <b>Mandays</b> agar durasi Development, SIT & UAT mengikuti mandays.</p>';
  if (sdlc.category(p) === 'PRL') return '<p class="muted small">💡 Isi Prioritas PRL agar durasi step menyesuaikan SLA client.</p>';
  return '';
}

/* ---------- Tab Mandays: rincian & revisi nego ---------- */

function tabMandays(el, p, redraw) {
  if (master.isNoCost(p.type)) {
    el.innerHTML = emptyState('💰', `Tipe ${esc(p.type)} tidak memakai mandays`, 'Durasi timeline PRL menyesuaikan SLA (tab Timeline).');
    return;
  }
  const revs = mandays.revisions(p);
  const cur = mandays.current(p);
  const calc = cur && p.costType ? projects.calculate({ ...p, mandays: cur.total }) : null;
  const cell = (v) => (Number(v) ? number(v) : '<span class="muted">-</span>');
  el.innerHTML = `
    <section class="card">
      <div class="card__head">
        <h3>💰 Mandays berlaku ${cur ? `<span class="badge tone-purple">${esc(cur.label)}</span> <span class="muted small">${dateLabel(cur.date)}</span>` : ''}</h3>
        <button class="btn btn--primary btn--sm" data-md-add>${cur ? '+ Revisi / Nego mandays' : '+ Isi rincian mandays'}</button>
      </div>
      ${cur
        ? `<div class="table-wrap"><table class="table table--compact">
            <thead><tr><th>Komponen</th><th class="num">Mandays</th><th>Timeline</th></tr></thead>
            <tbody>${mandays.PARTS.map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${cell(cur.md[x.key])}</td><td class="small muted">${x.timeline ? (mandays.daysFromMandays(cur.md[x.key]) ? `durasi ${mandays.daysFromMandays(cur.md[x.key])} hari kerja` : '-') : 'tidak masuk timeline'}</td></tr>`).join('')}</tbody>
            <tfoot><tr><th>Total</th><th class="num">${number(cur.total)} MD</th><th class="small">${calc ? `Price TCV ${rupiah(calc.priceTcv)} · ${esc(p.costType)}` : ''}</th></tr></tfoot>
          </table></div>
          ${cur.note ? `<p class="small">📝 ${esc(cur.note)}</p>` : ''}`
        : `<p class="muted">Belum ada rincian mandays${Number(p.mandays) ? ` — mandays project saat ini <b>${number(p.mandays)} MD</b> (belum dirinci)` : ''}. Rincian: Design & Development, SIT, UAT, Documentation, Live.</p>`}
      <p class="muted small">Total mandays menjadi Mandays project (Price TCV, Revenue & Gross Profit dihitung ulang). Durasi timeline <b>Development, SIT & UAT</b> = mandays komponennya (1 MD = 1 hari kerja).</p>
    </section>
    <section class="card">
      <div class="card__head"><h3>🕘 Riwayat penawaran & revisi nego <span class="muted small">${revs.length} revisi</span></h3></div>
      ${revs.length
        ? `<div class="table-wrap"><table class="table table--compact">
            <thead><tr><th>Revisi</th><th>Tanggal</th>${mandays.PARTS.map((x) => `<th class="num">${esc(x.key === 'dev' ? 'Dev' : x.label)}</th>`).join('')}<th class="num">Total</th><th class="num">Selisih</th><th>Catatan</th><th>Oleh</th><th></th></tr></thead>
            <tbody>${revs
              .map((r, i) => {
                const diff = i ? r.total - revs[i - 1].total : 0;
                return `<tr${i === revs.length - 1 ? ' class="is-current"' : ''}><td><b>${esc(r.label)}</b>${i === revs.length - 1 ? ' <span class="badge tone-green">berlaku</span>' : ''}</td><td>${dateLabel(r.date)}</td>
                  ${mandays.PARTS.map((x) => `<td class="num">${cell(r.md?.[x.key])}</td>`).join('')}
                  <td class="num"><b>${number(r.total)}</b></td>
                  <td class="num ${diff < 0 ? 'text-green' : diff > 0 ? 'text-red' : ''}">${i ? (diff > 0 ? '+' : '') + number(diff) : '-'}</td>
                  <td class="small">${esc(r.note || '')}</td><td class="small muted">${esc(r.byEmail || '')}</td>
                  <td>${auth.isAdmin() || r.byEmail === auth.currentUser()?.email ? `<button class="btn btn--icon btn--ghost btn--sm" data-md-del="${esc(r.id)}" title="Hapus revisi">✕</button>` : ''}</td></tr>`;
              })
              .join('')}</tbody>
          </table></div>`
        : '<p class="muted small">Belum ada riwayat.</p>'}
    </section>`;

  const save = (total, note) => projects.setMandays(p.id, total, note);
  const applyTimeline = async () => {
    const fresh = projects.get(p.id);
    if (sdlc.category(fresh) !== 'CR' || !sdlc.stepActivities(fresh.id).length) return;
    if (await confirmDialog('Terapkan durasi Development, SIT & UAT yang baru ke timeline SDLC? (hitung ulang dari realisasi — step yang sudah selesai tidak berubah)', { okText: 'Terapkan' })) {
      await attempt(() => sdlc.generate(projects.get(p.id), { reset: true }), 'Timeline disesuaikan dengan mandays');
    }
  };
  el.querySelector('[data-md-add]').onclick = () => openMandaysForm(p, async (input) => {
    await mandays.addRevision(projects.get(p.id), input, save);
    toast(`Mandays ${input.label} disimpan`);
    await applyTimeline();
    redraw();
  });
  el.querySelectorAll('[data-md-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirmDialog('Hapus revisi mandays ini?', { okText: 'Hapus', danger: true }))) return;
      if (await attempt(() => mandays.removeRevision(projects.get(p.id), b.dataset.mdDel, save).then(() => true), 'Revisi dihapus')) redraw();
    })
  );
}

/** Form revisi mandays (isi awal = revisi berlaku). */
function openMandaysForm(p, onSubmit) {
  const cur = mandays.current(p);
  const modal = openModal({
    title: cur ? 'Revisi / Nego Mandays' : 'Rincian Mandays',
    body: `
      <form class="form" data-form>
        <div class="form-grid">
          <label class="field span-2"><span>Label</span><input class="input" name="label" value="${esc(mandays.nextLabel(p))}" placeholder="Penawaran awal / Revisi 1 / Final nego" required /></label>
          <label class="field span-2"><span>Tanggal</span><input class="input" type="date" name="date" value="${today()}" /></label>
          ${mandays.PARTS.map((x) => `<label class="field span-2"><span>${esc(x.label)}${x.timeline ? ' <small class="muted">· timeline</small>' : ''}</span><input class="input num" type="number" min="0" step="0.5" name="md_${x.key}" value="${esc(cur?.md?.[x.key] || '')}" /></label>`).join('')}
          <div class="field span-2"><span>Total</span><b class="md-total" data-total></b></div>
          <label class="field span-4"><span>Catatan nego</span><textarea class="input" name="note" rows="2" placeholder="mis. Nego turun 5 MD di Development, disetujui PIC Bank"></textarea></label>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
          <button class="btn btn--primary" type="submit">Simpan</button>
        </div>
      </form>`,
  });
  const form = modal.el.querySelector('[data-form]');
  const read = () => Object.fromEntries(mandays.PARTS.map((x) => [x.key, form[`md_${x.key}`].value]));
  const total = () => {
    const t = mandays.totalOf(read());
    form.querySelector('[data-total]').textContent = `${number(t)} MD${cur ? ` (sebelumnya ${number(cur.total)})` : ''}`;
  };
  form.addEventListener('input', total);
  total();
  form.querySelector('[data-cancel]').onclick = modal.close;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await onSubmit({ label: form.label.value, date: form.date.value, note: form.note.value, md: read() });
      modal.close();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

/** Kartu status & riwayat hold project. */
function holdCard(p) {
  const list = holdSvc.holds(p);
  if (!list.length) return '';
  const cur = holdSvc.activeHold(p);
  return `
    <section class="card${cur ? ' card--hold' : ''}">
      <div class="card__head"><h3>⏸ Hold timeline ${cur ? `<span class="badge tone-amber">sedang hold sejak ${dateLabel(cur.from)} · ${holdSvc.holdDays(cur.from)} hari kerja</span>` : ''}</h3></div>
      ${cur ? '<p class="small muted">Selama hold, activity project ini tidak dihitung di workload member, tidak dianggap terlambat, dan tidak masuk saran Need Attention "Potensi delay". Klik <b>▶️ Lanjutkan</b> di atas untuk melanjutkan & menggeser timeline.</p>' : ''}
      <div class="table-wrap"><table class="table table--compact">
        <thead><tr><th>Mulai</th><th>Lanjut</th><th class="num">Hari kerja</th><th>Alasan</th><th>Timeline</th><th>Oleh</th></tr></thead>
        <tbody>${list
          .slice()
          .reverse()
          .map((h) => `<tr><td>${dateLabel(h.from)}</td><td>${h.to ? dateLabel(h.to) : '<span class="badge tone-amber">sedang hold</span>'}</td><td class="num">${h.to ? number(h.days) : number(holdSvc.holdDays(h.from))}</td><td class="small">${esc(h.reason || '-')}</td><td class="small">${h.to ? (h.shifted ? `digeser ${number(h.days)} hari kerja (${number(h.moved || 0)} step)` : 'tidak digeser') : '-'}</td><td class="small muted">${esc(h.byEmail || '')}</td></tr>`)
          .join('')}</tbody>
      </table></div>
    </section>`;
}

/** Form hold project. */
function openHoldForm(p, onDone) {
  const modal = openModal({
    title: `⏸ Hold project ${p.jiraNo || p.code}`,
    body: `
      <form class="form" data-form>
        <div class="form-grid">
          <label class="field span-2"><span>Mulai hold</span><input class="input" type="date" name="from" value="${today()}" required /></label>
          <label class="field span-4"><span>Alasan</span><textarea class="input" name="reason" rows="2" placeholder="mis. Menunggu keputusan bisnis bank / prioritas dialihkan"></textarea></label>
        </div>
        <p class="small muted">Status project menjadi <b>Hold</b>. Selama hold, activity project tidak dihitung di workload, tidak dianggap terlambat, dan tidak masuk saran Need Attention "Potensi delay".</p>
        <div class="form-actions"><button type="button" class="btn btn--ghost" data-cancel>Batal</button><button class="btn btn--primary" type="submit">⏸ Hold</button></div>
      </form>`,
  });
  const form = modal.el.querySelector('[data-form]');
  form.querySelector('[data-cancel]').onclick = modal.close;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await attempt(() => holdSvc.hold(p.id, { from: form.from.value, reason: form.reason.value }).then(() => true), 'Project di-hold')) {
      modal.close();
      onDone();
    }
  });
}

/** Form lanjutkan project dari hold. */
function openResumeForm(p, onDone) {
  const h = holdSvc.activeHold(p);
  const back = h.prevStatus && h.prevStatus !== holdSvc.HOLD_STATUS ? h.prevStatus : '';
  const modal = openModal({
    title: `▶️ Lanjutkan project ${p.jiraNo || p.code}`,
    body: `
      <form class="form" data-form>
        <div class="form-grid">
          <label class="field span-2"><span>Tanggal lanjut</span><input class="input" type="date" name="to" value="${today()}" min="${esc(h.from)}" required /></label>
          <label class="field span-2"><span>Status setelah lanjut</span><select class="input" name="status">${options(master.statusNames().filter((s) => s !== holdSvc.HOLD_STATUS && !master.isClosed(s)), back)}</select></label>
          <label class="field span-4 check"><input type="checkbox" name="shift" checked /> <span data-shift-label></span></label>
        </div>
        <p class="small muted">Hold sejak ${dateLabel(h.from)}${h.reason ? ` — ${esc(h.reason)}` : ''}. Step yang sudah selesai tidak berubah; step yang sedang berjalan hanya tanggal selesai rencananya yang digeser.</p>
        <div class="form-actions"><button type="button" class="btn btn--ghost" data-cancel>Batal</button><button class="btn btn--primary" type="submit">▶️ Lanjutkan</button></div>
      </form>`,
  });
  const form = modal.el.querySelector('[data-form]');
  const label = () => {
    const d = holdSvc.holdDays(h.from, form.to.value || today());
    form.querySelector('[data-shift-label]').textContent = `Geser rencana step yang belum selesai & target project ${d} hari kerja (lama hold)`;
  };
  form.to.addEventListener('input', label);
  label();
  form.querySelector('[data-cancel]').onclick = modal.close;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await attempt(() => holdSvc.resume(p.id, { to: form.to.value, shift: form.shift.checked, status: form.status.value }));
    if (res) {
      toast(`Project dilanjutkan${res.days && form.shift.checked ? ` · timeline digeser ${res.days} hari kerja` : ''}`);
      modal.close();
      onDone();
    }
  });
}

/** Urutan step/activity untuk export: step SDLC sesuai urutan, lalu activity lain menurut tanggal rencana. */
function orderedActivities(p) {
  const steps = sdlc.stepActivities(p.id);
  const ids = new Set(steps.map((a) => a.id));
  const others = activities
    .ofProject(p.id)
    .filter((a) => !ids.has(a.id))
    .sort((a, b) => (a.planStart || '').localeCompare(b.planStart || '') || (a.title || '').localeCompare(b.title || ''));
  return [...steps, ...others];
}

/** Export timeline (dari step … sampai step …) sebagai gambar PNG. */
function openTimelineExport(p) {
  const list = orderedActivities(p);
  const name = (a) => sdlc.stepName(a) || a.title;
  const opts = list.map((a, i) => `<option value="${i}">${esc(`${i + 1}. ${name(a)}`)}</option>`).join('');
  const modal = openModal({
    title: '📷 Export timeline sebagai gambar',
    wide: true,
    body: `
      <div class="form">
        <div class="form-grid">
          <label class="field span-2"><span>Dari step</span><select class="input" data-from>${opts}</select></label>
          <label class="field span-2"><span>Sampai step</span><select class="input" data-to>${opts}</select></label>
        </div>
        <div class="tl-preview" data-preview><p class="muted small">Menyiapkan gambar…</p></div>
        <div class="form-actions"><span class="muted small mr-auto" data-info></span><button type="button" class="btn btn--ghost" data-cancel>Tutup</button><button type="button" class="btn btn--primary" data-dl>⬇️ Unduh PNG</button></div>
      </div>`,
  });
  const fromSel = modal.el.querySelector('[data-from]');
  const toSel = modal.el.querySelector('[data-to]');
  toSel.value = String(list.length - 1);
  let blob = null;
  let url = '';
  const pick = () => {
    const a = Number(fromSel.value);
    const b = Number(toSel.value);
    return list.slice(Math.min(a, b), Math.max(a, b) + 1);
  };
  const build = async () => {
    const rows = pick().map((a) => {
      const st = master.activityStatus(a.status);
      const m = members.get(a.memberId);
      const late = a.planEnd && ((a.actualEnd && a.actualEnd > a.planEnd) || (!a.actualEnd && a.status !== 'done' && today() > a.planEnd));
      return { label: name(a), sub: m?.name || 'Belum di-assign', planStart: a.planStart, planEnd: a.planEnd, actualStart: a.actualStart, actualEnd: a.actualEnd, progress: a.progress, status: st.label, tone: late ? 'red' : st.tone };
    });
    const first = name(pick()[0]);
    const last = name(pick()[pick().length - 1]);
    blob = await timelineImage({
      title: `${p.jiraNo || p.code}${p.title ? ' — ' + p.title : ''}`,
      subtitle: `${clients.nameOf(p.clientId)} · ${p.type || '-'} · Status ${p.status || '-'} · Timeline: ${first}${last !== first ? ' s/d ' + last : ''} (${rows.length} step)`,
      rows,
    });
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    modal.el.querySelector('[data-preview]').innerHTML = `<img src="${url}" alt="Preview timeline" />`;
    modal.el.querySelector('[data-info]').textContent = `${rows.length} step · ${first}${last !== first ? ' → ' + last : ''}`;
  };
  fromSel.addEventListener('change', build);
  toSel.addEventListener('change', build);
  modal.el.querySelector('[data-cancel]').onclick = modal.close;
  modal.el.querySelector('[data-dl]').onclick = () => {
    if (!blob) return;
    const slug = (s) => String(s || '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Timeline-${slug(p.jiraNo || p.code)}-${slug(name(pick()[0]))}-sd-${slug(name(pick()[pick().length - 1]))}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  build();
}

function tabTimeline(el, p, redraw) {
  const acts = activities.ofProject(p.id);
  const done = acts.filter((a) => a.status === 'done').length;
  const avg = acts.length ? Math.round(acts.reduce((s, a) => s + (Number(a.progress) || 0), 0) / acts.length) : 0;
  el.innerHTML = `
    <section class="card">
      <div class="card__head"><h3>Milestone Project</h3></div>
      ${milestones(p)}
    </section>
    ${holdCard(p)}
    ${sdlcCard(p)}
    <section class="card">
      <div class="card__head">
        <h3>Activity (${acts.length}) · ${done} selesai</h3>
        <div class="row gap-sm">
          <div class="util" style="width:180px">${progressBar(avg, avg === 100 ? 'green' : 'blue')}<span>${avg}%</span></div>
          <select class="input input--sm" data-zoom>${options([{ k: 'day', l: 'Harian' }, { k: 'week', l: 'Mingguan' }, { k: 'month', l: 'Bulanan' }], 'day', { valueKey: 'k', labelKey: 'l' })}</select>
          ${acts.length ? '<button class="btn btn--ghost btn--sm" data-export-img title="Export timeline step tertentu sebagai gambar PNG">📷 Export gambar</button>' : ''}
          <button class="btn btn--primary btn--sm" data-add>+ Activity</button>
        </div>
      </div>
      <div data-gantt></div>
    </section>`;

  const draw = (zoom = 'day') => {
    const box = el.querySelector('[data-gantt]');
    if (!acts.length) {
      box.innerHTML = emptyState('🗓️', 'Belum ada activity', 'Tambahkan activity dan assign ke member.');
      return;
    }
    const byMember = new Map();
    acts.forEach((a) => {
      const k = a.memberId || '';
      if (!byMember.has(k)) byMember.set(k, []);
      byMember.get(k).push(a);
    });
    const groups = [...byMember.entries()].map(([mid, items]) => {
      const m = members.get(mid);
      return { label: m?.name || 'Belum di-assign', sub: m?.team || '', icon: members.avatar(m, 26), items };
    });
    const range = autoRange([...acts, { planStart: p.startDate, planEnd: p.target }]);
    ganttChart(box, { groups, ...range, zoom, label: (a) => master.activityStatus(a.status).label, onOpen: (id) => openActivityForm({ id, onSaved: redraw }) });
  };
  draw();
  el.querySelector('[data-zoom]').addEventListener('change', (e) => draw(e.target.value));
  el.querySelectorAll('[data-sdlc]').forEach((b) =>
    b.addEventListener('click', async () => {
      const mode = b.dataset.sdlc;
      if (mode === 'reset' && !(await confirmDialog('Hitung ulang jadwal dari realisasi? Step berikutnya mulai sehari kerja setelah step sebelumnya selesai (aktual), durasi rencana tiap step tetap. Progress & realisasi tidak berubah.'))) return;
      const res = await attempt(() => sdlc.generate(projects.get(p.id), { reset: mode === 'reset' }));
      if (res) {
        toast(`Timeline SDLC: ${res.created} dibuat, ${res.updated} diperbarui${res.removed ? `, ${res.removed} dihapus` : ''}`);
        redraw();
      }
    })
  );
  // PRL: ada / tidak ada solusi sementara → simpan, lalu sesuaikan timeline yang sudah ada
  el.querySelectorAll('[data-temp-sol]').forEach((b) =>
    b.addEventListener('click', async () => {
      const value = b.dataset.tempSol;
      if ((p.tempSolution === 'Tidak' ? 'Tidak' : '') === value) return;
      const ok = await attempt(async () => {
        await projects.save(p.id, { ...projects.get(p.id), tempSolution: value });
        if (sdlc.stepActivities(p.id).length) await sdlc.generate(projects.get(p.id), { reset: true });
        return true;
      }, value === 'Tidak' ? 'Tanpa solusi sementara — timeline disesuaikan' : 'Solusi sementara dipakai — timeline disesuaikan');
      if (ok) redraw();
    })
  );
  el.querySelectorAll('[data-open-step]').forEach((li) => li.addEventListener('click', () => openActivityForm({ id: li.dataset.openStep, onSaved: redraw })));
  el.querySelector('[data-export-img]')?.addEventListener('click', () => openTimelineExport(projects.get(p.id)));
  el.querySelector('[data-add]').addEventListener('click', () => openActivityForm({ preset: { projectId: p.id, planStart: p.startDate && p.startDate > today() ? p.startDate : today() }, onSaved: redraw }));
}

/* ---------- Tab: Member Assignment ---------- */

function tabMembers(el, p, redraw) {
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
        <p class="muted small">Pilihan member = user yang meng-handle client ${esc(clients.nameOf(p.clientId))} (atur di Setting → User & Client).</p>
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

const ACTION = { create: ['Dibuat', 'green'], update: ['Update', 'blue'], status: ['Status', 'purple'], member: ['Member', 'teal'], note: ['Catatan', 'amber'] };

function tabHistory(el, p, redraw) {
  const list = projects.history(p.id);
  el.innerHTML = `
    <section class="card">
      <form class="form" data-note>
        <div class="row gap-sm history-add">
          <input class="input" type="date" name="date" value="${today()}" title="Tanggal update" />
          <input class="input grow" name="note" placeholder="Tulis update / catatan progress project… (cth. Waiting UAT)" required />
          <button class="btn btn--primary">Tambah update</button>
        </div>
        <label class="check small"><input type="checkbox" name="remark" checked /> Jadikan <b>Remark</b> project (update terbaru tampil di List Project)</label>
      </form>
    </section>
    <section class="card">
      ${list.length ? `<ol class="history">
        ${list
          .map((h) => {
            const [label, tone] = ACTION[h.action] || [h.action, 'gray'];
            const editable = projects.canEditHistory(h);
            return `
            <li>
              <div class="history__dot tone-${tone}"></div>
              <div class="history__body">
                <div class="history__meta">
                  ${badge(label, tone)} <b>${esc(h.byEmail || '-')}</b> <span class="muted">· ${dateTimeLabel(h.createdAt)}</span>
                  ${editable ? `<span class="history__actions">
                    <button class="btn btn--icon btn--ghost btn--sm" data-hedit="${esc(h.id)}" title="Edit">✏️</button>
                    <button class="btn btn--icon btn--ghost btn--sm" data-hdel="${esc(h.id)}" title="Hapus">🗑️</button>
                  </span>` : ''}
                </div>
                ${h.note ? `<p>${esc(h.note)}</p>` : ''}
                ${(h.changes || []).length ? `<ul class="changes">${h.changes.map((c) => `<li><b>${esc(c.label)}</b>: <del>${esc(c.from)}</del> → <ins>${esc(c.to)}</ins></li>`).join('')}</ul>` : ''}
              </div>
            </li>`;
          })
          .join('')}
      </ol>` : emptyState('🕘', 'Belum ada history')}
    </section>`;

  el.querySelector('[data-note]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const note = f.note.value.trim();
    if (!note) return;
    if (await attempt(() => projects.addNote(p.id, note, { date: f.date.value, updateRemark: f.remark.checked }).then(() => true), 'Update ditambahkan')) redraw();
  });

  el.querySelectorAll('[data-hedit]').forEach((b) =>
    b.addEventListener('click', () => {
      const h = list.find((x) => x.id === b.dataset.hedit);
      const modal = openModal({
        title: 'Edit History Update',
        body: `
          <form class="form" data-hform>
            <label class="field"><span>Tanggal</span><input class="input" type="date" name="date" value="${h.createdAt.slice(0, 10)}" /></label>
            <label class="field"><span>Catatan</span><textarea class="input" name="note" rows="4">${esc(h.note || '')}</textarea></label>
            ${(h.changes || []).length ? '<p class="muted small">Rincian perubahan field (otomatis) tidak bisa diubah, hanya catatannya.</p>' : ''}
            <div class="form-actions">
              <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
              <button class="btn btn--primary">Simpan</button>
            </div>
          </form>`,
      });
      const form = modal.el.querySelector('[data-hform]');
      form.querySelector('[data-cancel]').onclick = modal.close;
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const ok = await attempt(() => projects.updateHistory(h.id, { note: form.note.value, date: form.date.value }).then(() => true), 'History diperbarui');
        if (ok) {
          modal.close();
          redraw();
        }
      });
    })
  );

  el.querySelectorAll('[data-hdel]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirmDialog('Hapus history update ini?', { okText: 'Hapus', danger: true }))) return;
      if (await attempt(() => projects.removeHistory(b.dataset.hdel).then(() => true), 'History dihapus')) redraw();
    })
  );
}

/* ---------- Halaman ---------- */

export default {
  path: '/project/detail',
  title: 'Detail Project',
  async render(el, params) {
    let p = projects.get(params.id);
    if (!p || !projects.list().some((x) => x.id === p.id)) {
      el.innerHTML = pageHeader({ title: 'Project tidak ditemukan', back: '#/project' }) + emptyState('📁', 'Project tidak ditemukan atau Anda tidak punya akses');
      return;
    }
    // history lebih lama dari yang dimuat saat login → ambil history project ini
    if (store.loadedSince('history')) {
      await store.ensureWhere('history', { projectId: p.id }).catch((err) => console.warn('Gagal memuat history project', err));
      p = projects.get(params.id) || p;
    }
    const tab = params.tab || 'data';
    const st = master.statusOf(p.status);
    el.innerHTML = `
      ${pageHeader({
        // judul memakai No Jira (Uniq ID bila Jira kosong)
        title: `${p.jiraNo || p.code}${p.title ? ' — ' + p.title : ''}`,
        subtitle: `${clients.nameOf(p.clientId)} · ${p.type || '-'} · ${number(p.mandays)} MD`,
        back: '#/project',
        actions: `
          <select class="input input--sm status-select tone-${st.tone}" data-status>${options(master.statusNames(), p.status)}</select>
          ${holdSvc.activeHold(p) ? '<button class="btn btn--ghost" data-resume title="Lanjutkan project & geser timeline">▶️ Lanjutkan</button>' : master.isClosed(p.status) ? '' : '<button class="btn btn--ghost" data-hold title="Tahan timeline project">⏸ Hold</button>'}
          <button class="btn btn--primary" data-edit>✏️ Edit</button>`,
      })}
      ${tabs(TABS, tab)}
      <div data-tab-body></div>`;

    const body = el.querySelector('[data-tab-body]');
    let current = tab;
    // render ulang halaman (router) dengan tab yang sedang aktif
    const redraw = () => (location.hash = `#/project/detail?id=${p.id}&tab=${current}&r=${Date.now()}`);
    const show = (t) => {
      current = t;
      history.replaceState(null, '', `#/project/detail?id=${p.id}&tab=${t}`);
      const fresh = projects.get(p.id);
      if (t === 'data') body.innerHTML = tabData(fresh);
      if (t === 'mandays') tabMandays(body, fresh, redraw);
      if (t === 'timeline') tabTimeline(body, fresh, redraw);
      if (t === 'members') tabMembers(body, fresh, redraw);
      if (t === 'history') tabHistory(body, fresh, redraw);
      if (t === 'object') tabObjects(body, fresh, redraw);
    };
    bindTabs(el, show);
    show(tab);

    el.querySelector('[data-hold]')?.addEventListener('click', () => openHoldForm(projects.get(p.id), redraw));
    el.querySelector('[data-resume]')?.addEventListener('click', () => openResumeForm(projects.get(p.id), redraw));
    el.querySelector('[data-edit]').addEventListener('click', () => openProjectForm({ id: p.id, onSaved: (saved) => (saved.id === p.id ? redraw() : null) }));
    el.querySelector('[data-status]').addEventListener('change', async (e) => {
      const ok = await attempt(() => projects.save(p.id, { ...projects.get(p.id), status: e.target.value }), `Status → ${e.target.value}`);
      if (ok) redraw();
    });
  },
};
