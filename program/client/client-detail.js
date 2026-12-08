/**
 * Detail Client — data kontrak, pemakaian free mandays, project, dan user yang meng-handle.
 */
import * as clients from '../../service/client.service.js';
import * as members from '../../service/member.service.js';
import * as projects from '../../service/project.service.js';
import * as auth from '../../service/auth.service.js';
import { esc, badge, pageHeader, emptyState, statCard, progressBar, confirmDialog, attempt, options } from '../../service/ui.service.js';
import { rupiah, rupiahShort, number, md, dateLabel, pct } from '../../service/format.service.js';
import { projectTable } from '../shared/project-table.js';
import { openClientForm } from './client-form.js';
import { navigate } from '../../service/router.service.js';
import * as maintenance from '../../service/maintenance.service.js';
import * as periodSvc from '../../service/period.service.js';
import { openPeriodForm } from './period-form.js';
import * as attention from '../../service/attention.service.js';
import { openAttentionForm, attentionItem, bindAttention } from '../attention/attention.js';

/** Tabel project per kategori biaya (Free Mandays / Waived) di periode berjalan. */
function costTable(rows, label) {
  if (!rows.length) return `<p class="muted small">Belum ada project ${label} di periode ini.</p>`;
  return `
    <table class="table table--compact">
      <thead><tr><th>Project</th><th>Tipe</th><th>Date</th><th class="num">Mandays</th></tr></thead>
      <tbody>${rows
        .map((p) => `<tr><td><a href="#/project/detail?id=${esc(p.id)}">${esc(p.code)}</a> ${esc(p.title || '')}</td><td>${esc(p.type)}</td><td>${dateLabel(p.date)}</td><td class="num">${number(p.allocated ?? p.mandays)}${p.allocated !== undefined && p.allocated !== Number(p.mandays) ? ` <small class="muted" title="dari ${number(p.mandays)} MD tiket">/ ${number(p.mandays)}</small>` : ''}${p.over ? ' <span class="badge tone-red" title="melebihi kuota">lebih</span>' : ''}</td></tr>`)
        .join('')}</tbody>
    </table>`;
}

export default {
  path: '/client/detail',
  title: 'Detail Client',
  render(el, params) {
    const c = clients.get(params.id);
    if (!c || !auth.canClient(c.id)) {
      el.innerHTML = pageHeader({ title: 'Client tidak ditemukan', back: '#/client' }) + emptyState('🏦', 'Client tidak ditemukan atau Anda tidak punya akses');
      return;
    }
    const m = clients.monitoring(c);
    const all = projects.list().filter((p) => p.clientId === c.id);
    const handlers = members.handlersOf(c.id);
    const tone = m.freePct >= 100 ? 'red' : m.freePct >= 80 ? 'amber' : 'green';

    el.innerHTML = `
      ${pageHeader({
        title: `${c.code} — ${c.name}`,
        subtitle: `${c.active === false ? 'Nonaktif · ' : ''}Kontrak ${dateLabel(c.contractDate)} · PM ${c.pmFrequency || '-'}`,
        back: '#/client',
        icon: c.logo ? clients.logoHtml(c, 36) : '🏦',
        actions: auth.isAdmin() ? '<button class="btn btn--ghost" data-del>🗑️ Hapus</button><button class="btn btn--primary" data-edit>✏️ Edit</button>' : '',
      })}
      <div class="stats stats--sm">
        ${statCard({ label: 'Price per Mandays', value: rupiah(c.pricePerMandays), tone: 'blue' })}
        ${statCard({ label: 'Free Mandays', value: `${number(m.freeUsed)} / ${number(m.freeQuota)} MD`, hint: `sisa ${number(m.freeRemaining)} MD`, tone: tone })}
        ${statCard({ label: 'Waived', value: md(m.waivedMandays), hint: `${m.waivedProjects.length} project`, tone: 'amber' })}
        ${statCard({ label: 'Mandays berbayar', value: md(m.billableMandays), tone: 'purple' })}
        ${statCard({ label: 'Revenue / GP', value: rupiahShort(m.revenue), hint: `GP ${rupiahShort(m.grossProfit)}`, tone: 'green' })}
        ${statCard({ label: 'Project', value: `${m.openProjects} open`, hint: `${m.totalProjects} total · ${m.bastPending} belum BAST`, tone: 'amber' })}
      </div>

      <div class="grid grid--2">
        <section class="card">
          <div class="card__head"><h3>🎁 Pemakaian Free Mandays</h3>
            <select class="input input--sm" data-free-period>${options(
              periodSvc.periods(c).map((per, i) => ({ id: per.id, label: `Periode ${i + 1}: ${dateLabel(per.start)} – ${dateLabel(per.end)}${per.id === m.range.period.id ? ' (berjalan)' : ''}` })),
              params.period || m.range.period.id,
              { valueKey: 'id', labelKey: 'label' }
            )}</select></div>
          <div data-free-body></div>
        </section>
        <section class="card">
          <div class="card__head"><h3>🤝 Waived</h3><span class="muted small">${number(m.waivedMandays)} MD · ${m.range.source}</span></div>
          ${costTable(m.waivedProjects, 'Waived')}
        </section>
      </div>

      <section class="card">
        <div class="card__head"><h3>📅 Periode Maintenance & Free Mandays</h3>${auth.isAdmin() ? '<button class="btn btn--primary btn--sm" data-period-new>+ Periode baru</button>' : ''}</div>
        <div data-periods></div>
      </section>

      <div>
        <section class="card">
          <div class="card__head"><h3>👥 PIC</h3>${auth.isAdmin() ? '<span class="small"><a href="#/settings?tab=users">Atur PIC MLPT</a> · <a href="#" data-edit-pic>Atur PIC Bank</a></span>' : ''}</div>
          <div class="pic-cols">
            <div>
              <h4 class="pic-cols__title">PIC MLPT (yang handle)</h4>
              <ul class="member-load">
                ${handlers.map((h) => `<li>${members.avatar(h, 28)}<div class="grow"><b>${esc(h.name)}</b><div class="muted small">${esc([h.position || h.team, h.email].filter(Boolean).join(' · ') || '-')}</div></div></li>`).join('') || '<li class="muted small">Belum ada user.</li>'}
              </ul>
            </div>
            <div>
              <h4 class="pic-cols__title">PIC Bank</h4>
              ${clients.pics(c.id).length
                ? `<ul class="member-load">${clients.pics(c.id).map((x) => `<li><span class="avatar" style="--size:28px;--hue:200">${esc(x.name.slice(0, 1).toUpperCase())}</span><div class="grow"><b>${esc(x.name)}</b><div class="muted small">${esc([x.position, x.email, x.phone].filter(Boolean).join(' · ') || '-')}</div></div></li>`).join('')}</ul>`
                : `<p class="muted small">Belum ada PIC Bank${auth.isAdmin() ? ' — tambahkan lewat ✏️ Edit' : ''}.</p>`}
            </div>
          </div>
          ${c.notes ? `<p class="small mt">${esc(c.notes)}</p>` : ''}
        </section>
      </div>

      ${(() => {
        const s = maintenance.summary(c);
        if (!s.hasContract || !s.tcv) return '';
        const now = new Date().getFullYear();
        return `
      <section class="card">
        <div class="card__head"><h3>💼 Kontrak Maintenance & Amortisasi</h3><span class="muted small">${periodSvc.currentPid(c) ? `PID <b>${esc(periodSvc.currentPid(c))}</b> · ` : ''}${dateLabel(s.start)} – ${dateLabel(s.end)} · ${s.months} bulan · ${s.status}</span></div>
        <div class="stats stats--sm">
          ${statCard({ label: 'Harga / tahun', value: rupiahShort(s.price), tone: 'blue' })}
          ${statCard({ label: 'Nilai Kontrak (TCV)', value: rupiahShort(s.tcv), hint: s.tcvAuto ? 'otomatis' : '', tone: 'purple' })}
          ${statCard({ label: 'Amortisasi / bulan', value: rupiahShort(s.monthly), tone: 'teal' })}
          ${statCard({ label: 'Terakui s/d hari ini', value: rupiahShort(s.toDate), hint: `sisa ${rupiahShort(s.remaining)}`, tone: 'green' })}
        </div>
        <table class="table table--compact">
          <thead><tr><th>Tahun</th><th>Periode</th><th class="num">Bulan</th><th class="num">Pengakuan (amortisasi)</th></tr></thead>
          <tbody>${maintenance
            .schedule(c)
            .map((r) => `<tr class="${r.year === now ? 'is-current' : ''}"><td><b>${r.year}</b>${r.year === now ? ' ' + badge('tahun berjalan', 'blue') : ''}</td><td>${dateLabel(r.from)} – ${dateLabel(r.to)}</td><td class="num">${r.months}</td><td class="num">${rupiah(r.amount)}</td></tr>`)
            .join('')}</tbody>
        </table>
      </section>`;
      })()}

      <section class="card att-group">
        <div class="card__head"><h3>⚠️ Need Attention <span class="muted small">${attention.openCount(c.id)} belum selesai</span></h3>
          <span class="row gap-sm"><a class="btn btn--ghost btn--sm" href="#/attention">Lihat semua</a><button class="btn btn--primary btn--sm" data-att-new>+ Catatan</button></span></div>
        <div class="att-list" data-att-list></div>
      </section>

      <section class="card card--flush">
        <div class="card__head card__head--pad"><h3>📁 Project (${all.length})</h3><a class="btn btn--sm btn--ghost" href="#/project?client=${esc(c.id)}&status=">Buka di List Project</a></div>
        ${all.length ? projectTable(all, { sortKey: 'date', sortDir: -1 }) : '<p class="muted small pad">Belum ada project.</p>'}
      </section>`;

    // ---------- Riwayat periode maintenance ----------
    const alloc = periodSvc.allocation(c);
    const list = periodSvc.periods(c);
    el.querySelector('[data-periods]').innerHTML = `
      <div class="table-wrap"><table class="table table--compact">
        <thead><tr><th>#</th><th>PID</th><th>Periode</th><th>Grace s/d</th><th>Status</th><th class="num">Free MD</th><th class="num">Terpakai</th><th class="num">Sisa</th><th class="num">Hangus</th><th class="num">TCV Maintenance</th><th>Catatan</th><th></th></tr></thead>
        <tbody>${list
          .map((per, i) => {
            const u = periodSvc.usage(c, per, alloc);
            const s = maintenance.summary({ contractDate: per.start, contractEnd: per.end, maintenancePrice: per.maintenancePrice, maintenanceTcv: per.maintenanceTcv });
            return `<tr class="${per.id === m.range.period.id ? 'is-current' : ''}">
              <td>${i + 1}</td>
              <td class="nowrap">${per.pid ? `<b>${esc(per.pid)}</b>` : '<span class="muted">-</span>'}</td>
              <td class="nowrap">${dateLabel(per.start)} – ${dateLabel(per.end)}</td>
              <td class="nowrap">${per.graceEnd ? dateLabel(per.graceEnd) : '<span class="muted">-</span>'}</td>
              <td>${badge(u.status.label, u.status.tone)}</td>
              <td class="num">${number(u.quota)}</td>
              <td class="num">${number(u.used)}</td>
              <td class="num ${u.remaining < 0 ? 'text-red' : ''}">${number(u.remaining)}</td>
              <td class="num ${u.forfeited ? 'text-red' : 'muted'}">${u.forfeited ? number(u.forfeited) : '-'}</td>
              <td class="num">${s.tcv ? rupiahShort(s.tcv) : '-'}</td>
              <td class="small">${esc(per.note || '')}</td>
              <td class="actions nowrap">
                <button class="btn btn--ghost btn--sm" data-period-view="${esc(per.id)}" title="Lihat pemakaian free mandays periode ini">🔎</button>
                ${auth.isAdmin() ? `<button class="btn btn--icon btn--ghost btn--sm" data-period-edit="${esc(per.id)}" title="Edit">✏️</button>${list.length > 1 ? `<button class="btn btn--icon btn--ghost btn--sm" data-period-del="${esc(per.id)}" title="Hapus">🗑️</button>` : ''}` : ''}
              </td>
            </tr>`;
          })
          .join('')}</tbody>
      </table></div>
      ${alloc.get('__none').used ? `<p class="small text-amber">⚠️ ${number(alloc.get('__none').used)} MD tiket Free Mandays bertanggal di luar semua periode (tidak dihitung).</p>` : ''}
      <p class="muted small">Pemakaian free mandays dihitung dari tanggal tiket (langsung terpotong, Cancel tidak dihitung). Selama masa grace, tiket memakai sisa kuota periode lama dulu; setelah grace lewat sisa kuota <b>hangus</b>.</p>`;

    // Pemakaian free mandays per periode (filter)
    const freeBody = el.querySelector('[data-free-body]');
    const showFree = (pid) => {
      const per = list.find((x) => x.id === pid) || m.range.period;
      const u = periodSvc.usage(c, per, alloc);
      const tone2 = u.pct >= 100 ? 'red' : u.pct >= 80 ? 'amber' : 'green';
      const rows = u.items.map((x) => ({ ...x.project, allocated: x.md, over: x.over }));
      freeBody.innerHTML = `
        <p class="small">${badge(u.status.label, u.status.tone)} Terpakai <b>${number(u.used)}</b> dari ${number(u.quota)} MD · sisa <b class="${u.remaining < 0 ? 'text-red' : ''}">${number(u.remaining)}</b> MD
          ${per.graceEnd ? ` · grace s/d ${dateLabel(per.graceEnd)}` : ''}${u.forfeited ? ` · <span class="text-red">hangus ${number(u.forfeited)} MD</span>` : ''}</p>
        <div class="util util--lg">${progressBar(Math.min(u.pct, 100), tone2)}<span>${pct(u.pct)}</span></div>
        ${costTable(rows, 'Free Mandays')}`;
    };
    const sel = el.querySelector('[data-free-period]');
    sel.addEventListener('change', () => showFree(sel.value));
    showFree(sel.value);
    el.querySelectorAll('[data-period-view]').forEach((b) =>
      b.addEventListener('click', () => {
        sel.value = b.dataset.periodView;
        showFree(sel.value);
        sel.closest('.card').scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
    );
    const reload = () => navigate(`/client/detail?id=${c.id}&r=${Date.now()}`);
    // Need Attention client ini (belum selesai)
    const attBox = el.querySelector('[data-att-list]');
    const drawAtt = () => {
      const list = attention.list({ clientId: c.id, scope: 'open' });
      attBox.innerHTML = list.length ? list.map((a) => attentionItem(a)).join('') : '<p class="muted small">Tidak ada catatan yang perlu perhatian ✅</p>';
      bindAttention(attBox, drawAtt);
    };
    drawAtt();
    el.querySelector('[data-att-new]').onclick = () => openAttentionForm({ clientId: c.id, onSaved: drawAtt });
    el.querySelector('[data-period-new]')?.addEventListener('click', () => openPeriodForm({ client: clients.get(c.id), onSaved: reload }));
    el.querySelectorAll('[data-period-edit]').forEach((b) => b.addEventListener('click', () => openPeriodForm({ client: clients.get(c.id), periodId: b.dataset.periodEdit, onSaved: reload })));
    el.querySelectorAll('[data-period-del]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!(await confirmDialog('Hapus periode ini dari riwayat? Pemakaian free mandays akan dihitung ulang.', { okText: 'Hapus', danger: true }))) return;
        if (await attempt(() => periodSvc.removePeriod(c.id, b.dataset.periodDel).then(() => true), 'Periode dihapus')) reload();
      })
    );

    el.querySelector('[data-edit-pic]')?.addEventListener('click', (e) => {
      e.preventDefault();
      el.querySelector('[data-edit]')?.click();
    });
    el.querySelector('[data-edit]')?.addEventListener('click', () => openClientForm({ id: c.id, onSaved: () => navigate(`/client/detail?id=${c.id}&r=${Date.now()}`) }));
    el.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Hapus client ${c.name}?`, { okText: 'Hapus', danger: true }))) return;
      if (await attempt(() => clients.remove(c.id).then(() => true), 'Client dihapus')) navigate('/client');
    });
  },
};
