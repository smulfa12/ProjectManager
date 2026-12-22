/**
 * Laporan → tab Laporan Aktivitas (inquiry aktivitas user)
 * Rangkuman project / PRL milik user: mulai, submit (selesai SIT), selesai,
 * dan status sampai SIT (PRL: SLA · CR: timeline). Admin bisa memilih user mana saja.
 */
import * as report from '../../service/activity-report.service.js';
import * as auth from '../../service/auth.service.js';
import * as clients from '../../service/client.service.js';
import { esc, emptyState, badge, statCard, periodFilter, toast } from '../../service/ui.service.js';
import { dateLabel, number, today } from '../../service/format.service.js';
import { downloadExcel } from '../../service/export.service.js';
import { jiraLink } from '../shared/project-table.js';
import * as store from '../../service/store.service.js';

const COLUMNS = [
  { label: 'Nama Project', value: (r) => r.p.title || r.p.code },
  { label: 'No Jira', value: (r) => r.p.jiraNo || '' },
  { label: 'Client', value: (r) => clients.nameOf(r.p.clientId) },
  { label: 'Kategori', value: (r) => r.category },
  { label: 'Tipe', value: (r) => r.p.type || '' },
  { label: 'Peran', value: (r) => r.roles.join(', ') },
  { label: 'Tanggal Mulai', value: (r) => r.start, type: 'date' },
  { label: 'Tanggal Submit (Selesai SIT)', value: (r) => r.submit.date, type: 'date' },
  { label: 'Sumber Tanggal Submit', value: (r) => r.submit.source },
  { label: 'Tanggal Selesai', value: (r) => r.end, type: 'date' },
  { label: 'Batas (Timeline / SLA)', value: (r) => r.limit.date, type: 'date' },
  { label: 'Dasar Batas', value: (r) => r.limit.source },
  { label: 'Status s/d SIT', value: (r) => r.status.label },
  { label: 'Status Project', value: (r) => r.p.status || '' },
];

function table(rows, showRole) {
  if (!rows.length) return emptyState('🧾', 'Tidak ada project / PRL', 'Ubah filter user, periode atau kategori.');
  return `
    <div class="card card--flush"><div class="table-wrap"><table class="table table--hover">
      <thead><tr>
        <th>Nama Project</th><th>No Jira</th><th>Kategori</th>${showRole ? '<th>Peran</th>' : ''}
        <th>Mulai</th><th>Submit (selesai SIT)</th><th>Selesai</th><th>Batas</th><th>Status s/d SIT</th>
      </tr></thead>
      <tbody>${rows
        .map(
          (r) => `<tr>
          <td><a href="#/project/detail?id=${esc(r.p.id)}"><b>${esc(r.p.title || r.p.code)}</b></a><div class="muted small">${esc(clients.nameOf(r.p.clientId))} · ${esc(r.p.status || '-')}</div></td>
          <td>${jiraLink(r.p)}</td>
          <td>${badge(r.category, r.category === 'PRL' ? 'purple' : 'blue')}<div class="muted small">${esc(r.p.type || '')}</div></td>
          ${showRole ? `<td class="small">${esc(r.roles.join(', '))}</td>` : ''}
          <td>${dateLabel(r.start)}</td>
          <td>${r.submit.date ? dateLabel(r.submit.date) : '<span class="muted">-</span>'}${r.submit.source ? `<div class="muted small">${esc(r.submit.source)}</div>` : ''}</td>
          <td>${r.end ? dateLabel(r.end) : '<span class="muted">-</span>'}</td>
          <td>${r.limit.date ? dateLabel(r.limit.date) : '<span class="muted">-</span>'}${r.limit.source ? `<div class="muted small">${esc(r.limit.source)}</div>` : ''}</td>
          <td>${badge(r.status.label, r.status.tone)}</td>
        </tr>`
        )
        .join('')}</tbody>
    </table></div></div>`;
}

/** Isi tab "Laporan Aktivitas" di menu Laporan. */
export function renderActivityReport(el, params = {}) {
  {
    const admin = auth.isAdmin();
    const list = report.selectableMembers();
    const me = auth.currentMember();
    const f = { memberId: params.member ?? (me?.id || ''), range: { from: '', to: '' }, cat: '', result: '' };
    if (!admin) f.memberId = me?.id || '';

    if (!admin && !me) {
      el.innerHTML = `${emptyState('👤', 'Akun Anda belum terdaftar sebagai user', 'Hubungi admin untuk didaftarkan di Pengaturan → User & Akses.')}`;
      return;
    }

    el.innerHTML = `
      <div class="row gap-sm" style="margin-bottom:12px">
        <p class="muted small grow" style="margin:0">Rangkuman project & PRL per user: mulai, submit (selesai SIT), selesai, dan status sampai SIT.</p>
        <button class="btn btn--primary" data-export>⬇ Export Excel</button>
      </div>
      <div class="card filter-card">
        <div class="form-grid form-grid--6">
          <label class="field span-2"><span>User</span>${
            admin
              ? `<select class="input" data-f="memberId"><option value="">Semua user</option>${list.map((m) => `<option value="${esc(m.id)}" ${m.id === f.memberId ? 'selected' : ''}>${esc(m.name)}${m.team ? ' · ' + esc(m.team) : ''}</option>`).join('')}</select>`
              : `<input class="input" value="${esc(me.name)}" disabled />`
          }</label>
          <label class="field"><span>Kategori</span><select class="input" data-f="cat"><option value="">CR & PRL</option><option value="CR">CR</option><option value="PRL">PRL</option></select></label>
          <label class="field span-2"><span>Status s/d SIT</span><select class="input" data-f="result">${report.RESULTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <div class="field span-6"><span>Periode tanggal mulai</span><div data-period></div></div>
        </div>
      </div>
      <div data-stats></div>
      <p class="muted small">Status dinilai sampai SIT. <b>PRL</b>: tanggal submit dibanding batas SLA permanen. <b>CR</b>: tanggal submit dibanding Target (timeline), atau rencana step SIT bila Target kosong.
        Tanggal submit diambil dari step SDLC "SIT" yang Done, atau perubahan status pertama ke status setelah SIT (Submitted, UAT, Done, …) di History.</p>
      <div data-body></div>`;

    const body = el.querySelector('[data-body]');
    const stats = el.querySelector('[data-stats]');
    let rows = [];

    const draw = () => {
      // periode lebih lama dari history yang dimuat saat login → muat lengkap lalu gambar ulang
      const from = f.range?.from || '';
      if (store.loadedSince('history') && (!from || from < store.loadedSince('history'))) {
        store.ensureFull('history', from).then(draw).catch((err) => toast(err.message, 'error'));
      }
      rows = report.build(f);
      const s = report.summary(rows);
      stats.innerHTML = `<div class="stats stats--sm">
        ${statCard({ label: 'Project / PRL', value: number(s.total), hint: `CR ${s.cr} · PRL ${s.prl}`, tone: 'blue' })}
        ${statCard({ label: 'Sudah submit (SIT)', value: number(s.submitted), hint: `${s.done} selesai`, tone: 'purple' })}
        ${statCard({ label: 'Lebih cepat', value: number(s.early), tone: 'teal' })}
        ${statCard({ label: 'Tepat waktu / Dalam SLA', value: number(s.ontime), tone: 'green' })}
        ${statCard({ label: 'Lewat timeline / SLA', value: number(s.late), tone: 'red' })}
        ${statCard({ label: 'Berjalan', value: number(s.open), tone: 'amber' })}
      </div>`;
      body.innerHTML = table(rows, admin && !f.memberId ? false : true);
    };

    el.querySelectorAll('[data-f]').forEach((s) => s.addEventListener('change', () => ((f[s.dataset.f] = s.value), draw())));
    periodFilter(el.querySelector('[data-period]'), (range) => ((f.range = range), draw()), 'this-year');

    el.querySelector('[data-export]').addEventListener('click', async () => {
      if (!rows.length) return toast('Tidak ada data untuk diekspor', 'error');
      const who = f.memberId ? list.find((m) => m.id === f.memberId)?.name || 'user' : 'Semua';
      try {
        await downloadExcel(`Laporan-Aktivitas-${who.replace(/\s+/g, '-')}-${today()}.xlsx`, 'Laporan Aktivitas', COLUMNS, rows);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
}
