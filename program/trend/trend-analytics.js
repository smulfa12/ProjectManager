/**
 * History Trend — tab Utilisasi Tim, SLA PRL, dan Estimasi vs Realisasi.
 */
import * as analytics from '../../service/analytics.service.js';
import * as clients from '../../service/client.service.js';
import * as master from '../../service/master.service.js';
import * as mandays from '../../service/mandays.service.js';
import { esc, options, emptyState, statCard, badge, toast } from '../../service/ui.service.js';
import { number, monthShort, today } from '../../service/format.service.js';
import { downloadExcel } from '../../service/export.service.js';
import { barChart, PALETTE } from '../shared/chart.js';

const KEY = 'pm.trend.analytics';
const load = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
};
const save = (patch) => sessionStorage.setItem(KEY, JSON.stringify({ ...load(), ...patch }));
const MONTHS = Array.from({ length: 12 }, (_, i) => monthShort(i));
const thisYear = Number(today().slice(0, 4));
const yearOptions = (sel) => options([thisYear - 2, thisYear - 1, thisYear, thisYear + 1].map(String), String(sel));
const chartWidth = (el, half = false) => {
  const w = Math.max(300, el.clientWidth - 40);
  return half && window.innerWidth > 1100 ? Math.max(300, (el.clientWidth - 16) / 2 - 40) : w;
};
const tone = (pct) => (pct >= 110 ? 'over' : pct >= 85 ? 'high' : pct >= 50 ? 'mid' : pct > 0 ? 'low' : 'zero');
const md = (v) => (v === null || v === undefined || v === '' ? '-' : number(Math.round(v * 10) / 10));

/* ---------- Utilisasi ---------- */

export function renderUtil(el) {
  const s = { year: thisYear, team: '', clientId: '', ...load().util };
  el.innerHTML = `
    <div class="toolbar">
      <select class="input input--sm" data-f="year">${yearOptions(s.year)}</select>
      <select class="input input--sm" data-f="team">${options(master.teams(), s.team, { empty: 'Semua tim' })}</select>
      <select class="input input--sm" data-f="clientId">${options(clients.list(), s.clientId, { valueKey: 'id', labelKey: 'name', empty: 'Semua client' })}</select>
    </div>
    <div data-out></div>`;
  const out = el.querySelector('[data-out]');
  const draw = () => {
    save({ util: s });
    const d = analytics.utilization({ year: Number(s.year), team: s.team, clientId: s.clientId });
    if (!d.rows.length) {
      out.innerHTML = `<section class="card">${emptyState('🧑‍💻', 'Tidak ada member', 'Ubah filter tim / client.')}</section>`;
      return;
    }
    const cur = Number(s.year) === thisYear ? Number(today().slice(5, 7)) - 1 : 11;
    const past = d.avg.slice(0, cur + 1).filter((v) => v > 0);
    const yearAvg = past.length ? Math.round(past.reduce((a, b) => a + b, 0) / past.length) : 0;
    const over = d.rows.filter((r) => r.values[cur].pct >= 110);
    const idle = d.rows.filter((r) => r.values[cur].pct < 50);
    out.innerHTML = `
      <div class="stats stats--sm">
        ${statCard({ label: `Rata-rata utilisasi ${s.year}`, value: `${yearAvg}%`, hint: `s/d ${MONTHS[cur]} · ${d.rows.length} member`, tone: 'blue' })}
        ${statCard({ label: `Bulan ${MONTHS[cur]}`, value: `${d.avg[cur]}%`, hint: cur ? `bulan lalu ${d.avg[cur - 1]}%` : '', tone: d.avg[cur] >= 110 ? 'red' : 'teal' })}
        ${statCard({ label: 'Overload (≥ 110%)', value: number(over.length), hint: over.map((r) => esc(r.member.name)).slice(0, 3).join(', ') || '-', tone: over.length ? 'red' : 'green' })}
        ${statCard({ label: 'Longgar (< 50%)', value: number(idle.length), hint: idle.map((r) => esc(r.member.name)).slice(0, 3).join(', ') || '-', tone: 'amber' })}
      </div>
      <section class="card">
        <div class="card__head"><h3>📈 Rata-rata utilisasi tim per bulan</h3><span class="muted small">jam beban ÷ kapasitas (hari kerja − cuti − libur)</span></div>
        ${barChart({ categories: MONTHS, series: [{ name: 'Utilisasi %', color: 'var(--blue)', values: d.avg }], format: (v) => `${v}%`, height: 220, width: chartWidth(out) })}
      </section>
      <section class="card">
        <div class="card__head"><h3>🧑‍💻 Utilisasi per member</h3>
          <span class="row gap-sm small"><span class="heat heat--low">&lt;50%</span><span class="heat heat--mid">50–84%</span><span class="heat heat--high">85–109%</span><span class="heat heat--over">≥110%</span></span></div>
        <div class="table-wrap"><table class="table table--compact heat-table">
          <thead><tr><th>Member</th><th>Tim</th>${MONTHS.map((m, i) => `<th class="center ${i === cur ? 'is-cur' : ''}">${m}</th>`).join('')}<th class="center">Rata²</th></tr></thead>
          <tbody>${d.rows
            .map((r) => {
              const vals = r.values.slice(0, cur + 1).filter((v) => v.capacity && v.pct > 0);
              const avg = vals.length ? Math.round(vals.reduce((a, v) => a + v.pct, 0) / vals.length) : 0;
              return `<tr><td><b>${esc(r.member.name)}</b></td><td class="small muted">${esc(r.member.team || '-')}</td>
                ${r.values.map((v, i) => `<td class="center"><span class="heat heat--${tone(v.pct)} ${i > cur ? 'is-plan' : ''}" title="${number(Math.round(v.hours))} / ${number(v.capacity)} jam">${v.pct ? `${v.pct}%` : '-'}</span></td>`).join('')}
                <td class="center"><b>${avg ? `${avg}%` : '-'}</b></td></tr>`;
            })
            .join('')}</tbody>
        </table></div>
        <p class="muted small">Bulan yang sudah lewat memakai tanggal <b>aktual</b> activity (bila diisi), bulan berjalan / depan memakai tanggal target (warna pudar = rencana). Jam/hari mengikuti aturan %workload: Alokasi → Estimasi jam → default per jenis; step SDLC yang tidak "Masuk workload", UAT/BAST/Waiting dan project hold tidak dihitung. Tanpa timesheet, angka ini adalah perkiraan beban, bukan jam kerja tercatat.</p>
      </section>`;
  };
  el.querySelectorAll('[data-f]').forEach((x) => x.addEventListener('change', () => ((s[x.dataset.f] = x.value), draw())));
  draw();
}

/* ---------- SLA PRL ---------- */

export function renderSla(el) {
  const s = { year: thisYear, clientId: '', ...load().sla };
  el.innerHTML = `
    <div class="toolbar">
      <select class="input input--sm" data-f="year">${yearOptions(s.year)}</select>
      <select class="input input--sm" data-f="clientId">${options(clients.list(), s.clientId, { valueKey: 'id', labelKey: 'name', empty: 'Semua client' })}</select>
    </div>
    <div data-out></div>`;
  const out = el.querySelector('[data-out]');
  const draw = () => {
    save({ sla: s });
    const d = analytics.slaTrend({ year: Number(s.year), clientId: s.clientId });
    if (!d.tickets) {
      out.innerHTML = `<section class="card">${emptyState('⏱️', 'Belum ada tiket PRL', `Tidak ada tiket PRL dilaporkan di ${s.year} untuk filter ini.`)}</section>`;
      return;
    }
    const pct = (v) => (v === null ? '-' : `${v}%`);
    const prs = master.prlPriorities();
    out.innerHTML = `
      <div class="stats stats--sm">
        ${statCard({ label: `Tiket PRL ${s.year}`, value: number(d.tickets), tone: 'blue' })}
        ${statCard({ label: 'SLA solusi sementara tercapai', value: pct(d.temp), tone: d.temp === null ? 'gray' : d.temp >= 90 ? 'green' : d.temp >= 75 ? 'amber' : 'red' })}
        ${statCard({ label: 'SLA solusi permanen tercapai', value: pct(d.perm), tone: d.perm === null ? 'gray' : d.perm >= 90 ? 'green' : d.perm >= 75 ? 'amber' : 'red' })}
        ${statCard({ label: 'Masih lewat SLA (belum selesai)', value: number(d.overdue), tone: d.overdue ? 'red' : 'green' })}
      </div>
      <div class="grid grid--2">
        <section class="card">
          <div class="card__head"><h3>✅ % SLA tercapai per bulan</h3></div>
          ${barChart({ categories: MONTHS, series: [{ name: 'Sementara', color: 'var(--teal)', values: d.months.map((m) => m.temp.pct ?? 0) }, { name: 'Permanen', color: 'var(--purple)', values: d.months.map((m) => m.perm.pct ?? 0) }], format: (v) => `${v}%`, height: 230, width: chartWidth(out, true) })}
        </section>
        <section class="card">
          <div class="card__head"><h3>🎫 Tiket per bulan per prioritas</h3></div>
          ${barChart({ categories: MONTHS, series: prs.map((p, i) => ({ name: p, color: ['var(--red)', 'var(--amber)', 'var(--blue)', 'var(--gray)'][i] || PALETTE[i % PALETTE.length], values: d.months.map((m) => m.byPriority[i]) })), format: number, height: 230, width: chartWidth(out, true) })}
        </section>
      </div>
      <section class="card">
        <div class="table-wrap"><table class="table table--compact">
          <thead><tr><th>Bulan</th><th class="num">Tiket</th>${prs.map((p) => `<th class="num">${esc(p)}</th>`).join('')}<th class="num">Sementara tercapai</th><th class="num">Permanen tercapai</th><th class="num">Lewat SLA</th><th class="num">Rata² selesai (jam)</th></tr></thead>
          <tbody>${d.months
            .map((m) => `<tr class="${m.tickets ? '' : 'is-muted'}"><td>${MONTHS[m.month - 1]} ${s.year}</td><td class="num">${number(m.tickets)}</td>${m.byPriority.map((n) => `<td class="num">${n || '-'}</td>`).join('')}
              <td class="num">${m.temp.total ? `${m.temp.met}/${m.temp.total} (${m.temp.pct}%)` : '-'}</td>
              <td class="num">${m.perm.total ? `${m.perm.met}/${m.perm.total} (${m.perm.pct}%)` : '-'}</td>
              <td class="num ${m.overdue ? 'text-red' : ''}">${m.overdue || '-'}</td>
              <td class="num">${m.avgHours ?? '-'}</td></tr>`)
            .join('')}</tbody>
        </table></div>
        <p class="muted small">Bulan = waktu lapor tiket. "Tercapai" = selesai sebelum batas SLA, dibandingkan dengan semua tiket yang sudah selesai atau sudah lewat batas. Tiket yang masih berjalan dan belum lewat batas belum dihitung.</p>
      </section>`;
  };
  el.querySelectorAll('[data-f]').forEach((x) => x.addEventListener('change', () => ((s[x.dataset.f] = x.value), draw())));
  draw();
}

/* ---------- Estimasi vs Realisasi ---------- */

export function renderEstimate(el) {
  const s = { year: '', clientId: '', closedOnly: true, ...load().est };
  el.innerHTML = `
    <div class="toolbar">
      <select class="input input--sm" data-f="year">${options(analytics.yearsOfProjects(), String(s.year), { empty: 'Semua tahun' })}</select>
      <select class="input input--sm" data-f="clientId">${options(clients.list(), s.clientId, { valueKey: 'id', labelKey: 'name', empty: 'Semua client' })}</select>
      <label class="check small"><input type="checkbox" data-closed ${s.closedOnly ? 'checked' : ''} /> Hanya project selesai</label>
      <div class="toolbar__right"><button class="btn btn--ghost btn--sm" data-export>⬇ Excel</button></div>
    </div>
    <div data-out></div>`;
  const out = el.querySelector('[data-out]');
  let rows = [];
  const draw = () => {
    save({ est: s });
    rows = analytics.estimateVsActual(s);
    const withActual = rows.filter((r) => r.actual > 0);
    if (!rows.length) {
      out.innerHTML = `<section class="card">${emptyState('📐', 'Belum ada data', 'Tidak ada project dengan Mandays untuk filter ini.')}</section>`;
      return;
    }
    const sumF = withActual.reduce((a, r) => a + r.final, 0);
    const sumA = withActual.reduce((a, r) => a + r.actual, 0);
    const overall = sumF ? Math.round(((sumA - sumF) / sumF) * 100) : null;
    const over = withActual.filter((r) => r.pct > 10);
    const negoTotal = rows.reduce((a, r) => a + Math.max(0, r.nego), 0);
    const parts = analytics.partSummary(withActual).filter((x) => x.est || x.actual);
    out.innerHTML = `
      <div class="stats stats--sm">
        ${statCard({ label: 'Mandays disepakati vs realisasi', value: overall === null ? '-' : `${overall > 0 ? '+' : ''}${overall}%`, hint: `${md(sumF)} MD → ${md(sumA)} MD · ${withActual.length} project`, tone: overall === null ? 'gray' : overall > 10 ? 'red' : overall < -10 ? 'amber' : 'green' })}
        ${statCard({ label: 'Melebihi estimasi > 10%', value: number(over.length), hint: over.slice(0, 3).map((r) => esc(r.project.jiraNo || r.project.code)).join(', ') || '-', tone: over.length ? 'red' : 'green' })}
        ${statCard({ label: 'Turun karena nego', value: `${md(negoTotal)} MD`, hint: `penawaran awal → mandays final, ${rows.filter((r) => r.nego > 0).length} project`, tone: 'purple' })}
        ${statCard({ label: 'Belum ada tanggal aktual', value: number(rows.length - withActual.length), hint: 'isi Aktual Mulai di activity agar terhitung', tone: 'gray' })}
      </div>
      ${parts.length ? `<section class="card">
        <div class="card__head"><h3>🧩 Per komponen mandays</h3><span class="muted small">estimasi (revisi terakhir) vs realisasi, project yang sudah ada realisasi</span></div>
        ${barChart({ categories: parts.map((x) => x.label), series: [{ name: 'Estimasi', color: 'var(--blue)', values: parts.map((x) => x.est) }, { name: 'Realisasi', color: 'var(--amber)', values: parts.map((x) => x.actual) }], format: (v) => `${md(v)} MD`, height: 220, width: chartWidth(out) })}
      </section>` : ''}
      <section class="card">
        <div class="table-wrap"><table class="table table--compact table--stack">
          <thead><tr><th>Project</th><th>Client</th><th>Status</th><th class="num">Penawaran awal</th><th class="num">Final (nego)</th><th class="num">Realisasi</th><th class="num">Selisih</th>${mandays.PARTS.filter((x) => x.timeline).map((x) => `<th class="num">${esc(x.label.replace('Design & ', ''))} est/real</th>`).join('')}<th class="num">Durasi (hari kerja)</th></tr></thead>
          <tbody>${rows
            .map((r) => {
              const p = r.project;
              const st = master.statusOf(p.status);
              const cls = r.pct === null || !r.actual ? 'muted' : r.pct > 10 ? 'text-red' : r.pct < -10 ? 'text-amber' : 'text-green';
              return `<tr>
                <td><a href="#/project/detail?id=${esc(p.id)}"><b>${esc(p.jiraNo || p.code)}</b></a> ${esc(p.title)}<br /><small class="muted">${esc(p.type || '')} · ${r.startedCount}/${r.activities} activity berjalan</small></td>
                <td>${esc(clients.get(p.clientId)?.code || '-')}</td>
                <td>${badge(st.name, st.tone)}</td>
                <td class="num">${md(r.initial)}</td>
                <td class="num">${md(r.final)}${r.nego > 0 ? `<br /><small class="muted">−${md(r.nego)} nego</small>` : ''}</td>
                <td class="num"><b>${r.actual ? md(r.actual) : '-'}</b></td>
                <td class="num ${cls}">${r.actual ? `${r.diff > 0 ? '+' : ''}${md(r.diff)} (${r.pct > 0 ? '+' : ''}${r.pct}%)` : '-'}</td>
                ${mandays.PARTS.filter((x) => x.timeline).map((x) => `<td class="num small">${md(r.est?.[x.key] || 0)} / ${md(r.parts[x.key] || 0)}</td>`).join('')}
                <td class="num small">${r.duration ? `${r.duration}${r.targetDays ? ` / ${r.targetDays} target` : ''}` : '-'}</td>
              </tr>`;
            })
            .join('')}</tbody>
        </table></div>
        <p class="muted small"><b>Cara hitung realisasi:</b> hari kerja dari <i>Aktual Mulai</i> s/d <i>Aktual Selesai</i> (atau hari ini bila masih berjalan) × jam/hari activity (Alokasi → Estimasi jam → default) ÷ 8, dijumlah per project. Aplikasi belum punya timesheet, jadi realisasi adalah perkiraan dari durasi aktual — makin rapi tanggal aktual & alokasi diisi, makin akurat. Komponen ditentukan dari nama step (Development/Design, SIT, UAT).</p>
      </section>`;
  };
  el.querySelectorAll('[data-f]').forEach((x) => x.addEventListener('change', () => ((s[x.dataset.f] = x.value), draw())));
  el.querySelector('[data-closed]').addEventListener('change', (e) => ((s.closedOnly = e.target.checked), draw()));
  el.querySelector('[data-export]').addEventListener('click', async () => {
    if (!rows.length) return toast('Tidak ada data', 'error');
    const cols = [
      { label: 'No Jira', value: (r) => r.project.jiraNo || '' },
      { label: 'Uniq ID', value: (r) => r.project.code || '' },
      { label: 'Nama Project', value: (r) => r.project.title },
      { label: 'Client', value: (r) => clients.get(r.project.clientId)?.code || '' },
      { label: 'Tipe', value: (r) => r.project.type || '' },
      { label: 'Status', value: (r) => r.project.status || '' },
      { label: 'Penawaran awal (MD)', value: (r) => r.initial },
      { label: 'Final (MD)', value: (r) => r.final },
      { label: 'Realisasi (MD)', value: (r) => r.actual },
      { label: 'Selisih (MD)', value: (r) => r.diff },
      { label: 'Selisih %', value: (r) => r.pct },
      ...mandays.PARTS.flatMap((x) => [
        { label: `${x.label} estimasi`, value: (r) => Number(r.est?.[x.key]) || 0 },
        { label: `${x.label} realisasi`, value: (r) => r.parts[x.key] || 0 },
      ]),
      { label: 'Durasi aktual (hari kerja)', value: (r) => r.duration },
      { label: 'Durasi target (hari kerja)', value: (r) => r.targetDays },
    ];
    try {
      await downloadExcel(`Estimasi-vs-Realisasi-${today()}.xlsx`, 'Estimasi vs Realisasi', cols, rows);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  draw();
}
