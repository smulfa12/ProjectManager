/**
 * Detail Project — tab Data Project, Mandays (rincian & revisi nego), Timeline, Member Assignment, History Update.
 */
import { tabObjects } from '../object/object-tab.js';
import * as projects from '../../service/project.service.js';
import * as clients from '../../service/client.service.js';
import * as master from '../../service/master.service.js';
import { esc, pageHeader, tabs, bindTabs, badge, emptyState, options, attempt } from '../../service/ui.service.js';
import { rupiah, number, md, dateLabel, dateTimeLabel, daysUntil } from '../../service/format.service.js';
import { openProjectForm } from './project-form.js';
import { jiraLink, priorityBadge } from '../shared/project-table.js';
import * as sla from '../../service/sla.service.js';
import * as holdSvc from '../../service/hold.service.js';
import * as store from '../../service/store.service.js';
import { openHoldForm, openResumeForm, tabTimeline } from './project-timeline.js';
import { tabMandays } from './project-mandays.js';
import { tabMembers } from './project-members.js';
import { tabHistory } from './project-history.js';
const TABS = [
  ['data', '📄 Ringkasan'],
  ['timeline', '🗓️ Timeline'],
  ['history', '🕘 History'],
  ['object', '🧩 Object'],
];
// tab lama Mandays & Member sekarang bagian dari Ringkasan
const OLD_TABS = { mandays: 'mandays', members: 'members' };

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
    const focus = OLD_TABS[params.tab] || '';
    const tabList = TABS;
    let tab = focus ? 'data' : params.tab || 'data';
    if (!tabList.some(([k]) => k === tab)) tab = 'data';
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
      ${tabs(tabList, tab)}
      <div data-tab-body></div>`;

    const body = el.querySelector('[data-tab-body]');
    let current = tab;
    // render ulang halaman (router) dengan tab yang sedang aktif
    const redraw = () => (location.hash = `#/project/detail?id=${p.id}&tab=${current}&r=${Date.now()}`);
    const show = (t) => {
      current = t;
      history.replaceState(null, '', `#/project/detail?id=${p.id}&tab=${t}`);
      const fresh = projects.get(p.id);
      if (t === 'data') {
        const noCost = master.isNoCost(fresh.type); // PRL dkk.: tanpa mandays
        body.innerHTML = `${tabData(fresh)}
          ${noCost ? '' : '<h2 class="section-title" id="sec-mandays">💰 Mandays & revisi nego</h2><div data-sec-mandays></div>'}
          <h2 class="section-title" id="sec-members">👥 Tim & alokasi mandays</h2><div data-sec-members></div>`;
        if (!noCost) tabMandays(body.querySelector('[data-sec-mandays]'), fresh, redraw);
        tabMembers(body.querySelector('[data-sec-members]'), fresh, redraw);
      }
      if (t === 'timeline') tabTimeline(body, fresh, redraw);
      if (t === 'history') tabHistory(body, fresh, redraw);
      if (t === 'object') tabObjects(body, fresh, redraw);
    };
    bindTabs(el, show);
    show(tab);
    if (focus) requestAnimationFrame(() => el.querySelector(`#sec-${focus}`)?.scrollIntoView({ block: 'start' }));

    el.querySelector('[data-hold]')?.addEventListener('click', () => openHoldForm(projects.get(p.id), redraw));
    el.querySelector('[data-resume]')?.addEventListener('click', () => openResumeForm(projects.get(p.id), redraw));
    el.querySelector('[data-edit]').addEventListener('click', () => openProjectForm({ id: p.id, onSaved: (saved) => (saved.id === p.id ? redraw() : null) }));
    el.querySelector('[data-status]').addEventListener('change', async (e) => {
      const ok = await attempt(() => projects.save(p.id, { ...projects.get(p.id), status: e.target.value }), `Status → ${e.target.value}`);
      if (ok) redraw();
    });
  },
};
