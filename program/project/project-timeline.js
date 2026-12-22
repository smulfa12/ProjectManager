/**
 * Detail Project — Tab Timeline project: milestone, tahapan SDLC, hold / lanjutkan, gantt activity & export gambar.
 */
import * as projects from '../../service/project.service.js';
import * as clients from '../../service/client.service.js';
import * as master from '../../service/master.service.js';
import * as activities from '../../service/activity.service.js';
import * as members from '../../service/member.service.js';
import { esc, emptyState, options, toast, attempt, progressBar, openModal, confirmDialog } from '../../service/ui.service.js';
import { number, dateLabel, diffDays, today } from '../../service/format.service.js';
import * as sla from '../../service/sla.service.js';
import * as sdlc from '../../service/sdlc.service.js';
import * as mandays from '../../service/mandays.service.js';
import { openActivityForm } from '../activity/activity-form.js';
import { ganttChart, autoRange } from '../shared/gantt.js';
import * as holdSvc from '../../service/hold.service.js';
import { timelineImage } from '../shared/timeline-image.js';

export function milestones(p) {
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
export function sdlcCard(p) {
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
      ${has ? '' : `<p class="muted small">Step diatur di Pengaturan → Tahapan SDLC (umum / khusus client). Timeline dibuat berurutan mulai ${p.startDate ? 'Start project' : cat === 'PRL' ? 'Waktu Lapor / Date' : 'Date project'}; tiap step jadi activity (Gantt, Kanban, reminder).</p>`}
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


export function holdCard(p) {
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
export function openHoldForm(p, onDone) {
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
export function openResumeForm(p, onDone) {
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

export function tabTimeline(el, p, redraw) {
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
