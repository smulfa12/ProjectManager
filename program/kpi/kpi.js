/**
 * Menu ⭐ Penilaian KPI — rekan satu client saling menilai, per semester.
 *  Tab: Nilai rekan · Hasil saya · Rekap (admin) · Pengaturan (admin)
 *  Menu hanya tampil untuk admin & user yang dicentang "Menu KPI" (Pengaturan → User & Akses).
 */
import * as kpi from '../../service/kpi.service.js';
import * as auth from '../../service/auth.service.js';
import * as store from '../../service/store.service.js';
import * as members from '../../service/member.service.js';
import * as clients from '../../service/client.service.js';
import * as excel from '../../service/excel.service.js';
import { esc, pageHeader, tabs, bindTabs, openModal, attempt, confirmDialog, toast, options, emptyState, badge } from '../../service/ui.service.js';
import { dateLabel } from '../../service/format.service.js';

const f1 = (n) => (n ? n.toFixed(1).replace('.', ',') : '-');
const stars = (n) => `<span class="kpi-stars" aria-label="${n} dari 5">${'★'.repeat(Math.round(n))}<i>${'★'.repeat(5 - Math.round(n))}</i></span>`;
const bar = (n) => `<span class="kpi-score"><i style="width:${(n / 5) * 100}%"></i></span><b>${f1(n)}</b>`;
const missingNote = () => `<section class="card">${emptyState('🩺', 'Tabel KPI belum ada', 'Admin perlu menjalankan migrasi 027 (Pengaturan → Data, Backup & Database → Database).')}</section>`;

/* ---------- Form penilaian ---------- */

function openReviewForm({ client, peer, onSaved }) {
  const me = auth.currentMember();
  const cfg = kpi.config();
  const r = kpi.reviewOf(cfg.period, client.id, me.id, peer.id);
  const val = { ...(r?.scores || {}) };
  const sup = kpi.support(peer.id, client.id, cfg.period, me.id);
  const row = (c) => `
    <div class="kpi-crit">
      <div><b>${esc(c.label)}</b>${c.desc ? `<small class="muted">${esc(c.desc)}</small>` : ''}</div>
      <div class="kpi-pick" role="radiogroup" aria-label="${esc(c.label)}" data-crit="${esc(c.key)}">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="${val[c.key] === n}" aria-label="${n}" data-n="${n}" class="${val[c.key] >= n ? 'on' : ''}">★</button>`).join('')}
      </div>
    </div>`;
  const modal = openModal({
    title: `⭐ Nilai ${peer.name} · ${client.code} · ${kpi.periodLabel(cfg.period)}`,
    body: `
      <form class="form" data-f>
        ${cfg.criteria.map(row).join('')}
        <label class="field"><span>Catatan (opsional, hanya terlihat oleh admin)</span><textarea class="input" name="note" rows="2" maxlength="1000">${esc(r?.note || '')}</textarea></label>
        <div class="kpi-sup small">📊 Data pendukung ${esc(peer.name.split(' ')[0])} di ${esc(client.code)}, ${esc(kpi.periodLabel(cfg.period))}:
          <span><b>${sup.shared}</b> project bersama Anda</span>
          <span><b>${sup.done}</b> dari ${sup.total} activity selesai</span>
          <span><b>${sup.onTimePct == null ? '-' : sup.onTimePct + '%'}</b> tepat waktu</span></div>
        <div class="form-actions"><span class="muted small mr-auto" data-avg></span><button type="button" class="btn btn--ghost" data-close>Batal</button><button class="btn btn--primary">${r ? 'Simpan perubahan' : 'Kirim penilaian'}</button></div>
      </form>`,
  });
  const f = modal.el.querySelector('[data-f]');
  const avg = () => (f.querySelector('[data-avg]').textContent = Object.keys(val).length ? `Rata-rata ${f1(kpi.weighted(val, cfg.criteria))}` : '');
  f.querySelectorAll('[data-crit]').forEach((g) =>
    g.querySelectorAll('[data-n]').forEach((b) =>
      (b.onclick = () => {
        const n = Number(b.dataset.n);
        val[g.dataset.crit] = n;
        g.querySelectorAll('[data-n]').forEach((x) => {
          x.classList.toggle('on', Number(x.dataset.n) <= n);
          x.setAttribute('aria-checked', String(Number(x.dataset.n) === n));
        });
        avg();
      })
    )
  );
  avg();
  f.querySelector('[data-close]').onclick = modal.close;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const empty = cfg.criteria.filter((c) => !val[c.key]);
    if (empty.length) return toast(`Isi bintang untuk: ${empty.map((c) => c.label).join(', ')}`, 'error');
    const ok = await attempt(async () => (await kpi.saveReview({ clientId: client.id, revieweeId: peer.id, scores: val, note: f.note.value }), true), `Penilaian untuk ${peer.name} disimpan`);
    if (ok) {
      modal.close();
      onSaved?.();
    }
  };
}

/* ---------- Tab: Nilai rekan ---------- */

function renderReview(el) {
  const me = auth.currentMember();
  const cfg = kpi.config();
  if (!kpi.eligible(me)) {
    el.innerHTML = `<section class="card">${emptyState('🛡️', auth.isAdmin() ? 'Admin tidak ikut menilai' : 'Belum bisa menilai', auth.isAdmin() ? 'Admin mengatur periode & kriteria dan melihat rekap. Penilaian diisi oleh member & PM yang meng-handle client.' : 'Akun Anda belum terdaftar sebagai user aktif.')}</section>`;
    return;
  }
  const groups = kpi.peerGroups(me);
  const prog = kpi.myProgress(cfg.period, me);
  const open = kpi.isOpen(cfg.period);
  const viewing = Boolean(auth.viewAsMember());
  el.innerHTML = `
    <section class="card kpi">
      <div class="kpi-head">
        <div><b>${esc(kpi.periodLabel(cfg.period))}</b> ${open ? badge('Dibuka', 'green') : badge('Ditutup', 'gray')}</div>
        <div class="kpi-prog">Anda sudah menilai <b>${prog.done} dari ${prog.total}</b> rekan<span class="kpi-bar"><i style="width:${prog.total ? (prog.done / prog.total) * 100 : 0}%"></i></span></div>
      </div>
      ${!open ? '<p class="alert alert--info small">Periode penilaian sedang ditutup. Penilaian bisa diisi lagi saat admin membuka periode.</p>' : ''}
      ${viewing ? '<p class="alert alert--warn small">👁 Mode "lihat sebagai": penilaian tidak ditampilkan & tidak bisa diisi atas nama user lain.</p>' : ''}
      ${groups.length
        ? groups
            .map(
              (g) => `
        <div class="kpi-client">${esc(g.client.code)} · ${esc(g.client.name)}</div>
        <ul class="kpi-list">${g.peers
          .map((p) => {
            const r = viewing ? null : kpi.reviewOf(cfg.period, g.client.id, me.id, p.id);
            const sup = kpi.support(p.id, g.client.id, cfg.period, me.id);
            return `<li class="kpi-row">
              ${members.avatar(p, 34)}
              <div class="kpi-row__t"><b>${esc(p.name)}</b><small class="muted">${esc(p.position || p.team || '')}${sup.shared ? ` · ${sup.shared} project bersama` : ''}</small></div>
              ${viewing ? '' : r ? `<span class="kpi-row__s">${stars(kpi.weighted(r.scores, cfg.criteria))}</span>${badge('✓ Dinilai', 'green')}` : badge('Belum', 'gray')}
              ${open && !viewing ? `<button class="btn btn--sm ${r ? 'btn--ghost' : 'btn--primary'}" data-rate="${esc(g.client.id)}|${esc(p.id)}">${r ? 'Ubah' : 'Nilai'}</button>` : ''}
            </li>`;
          })
          .join('')}</ul>`
            )
            .join('')
        : emptyState('👥', 'Belum ada rekan', 'Rekan = user lain yang meng-handle client yang sama dengan Anda.')}
      <p class="muted small">🔒 Nilai yang Anda berikan tidak terlihat oleh rekan. Setelah periode ditutup, setiap orang hanya melihat <b>rata-rata</b> nilainya sendiri tanpa nama penilai.</p>
    </section>`;
  el.querySelectorAll('[data-rate]').forEach(
    (b) =>
      (b.onclick = () => {
        const [cid, pid] = b.dataset.rate.split('|');
        openReviewForm({ client: clients.get(cid), peer: members.get(pid), onSaved: () => renderReview(el) });
      })
  );
}

/* ---------- Tab: Hasil saya ---------- */

function renderMine(el) {
  const me = auth.currentMember();
  const crit = kpi.config().criteria;
  const rows = kpi.myResults(me);
  const byPeriod = new Map();
  rows.forEach((r) => byPeriod.set(r.period, [...(byPeriod.get(r.period) || []), r]));
  el.innerHTML = `
    <section class="card">
      <div class="card__head"><h3>🏅 Hasil KPI saya</h3></div>
      ${rows.length
        ? [...byPeriod]
            .map(
              ([p, list]) => `
        <h4 class="kpi-client">${esc(kpi.periodLabel(p))}</h4>
        <div class="table-wrap"><table class="table table--stack">
          <thead><tr><th>Client</th><th>Nilai</th>${crit.map((c) => `<th class="num">${esc(c.label)}</th>`).join('')}<th class="num">Penilai</th></tr></thead>
          <tbody>${list.map((r) => `<tr><td><b>${esc(clients.get(r.clientId)?.code || '-')}</b></td><td class="nowrap">${bar(Number(r.score))}</td>${crit.map((c) => `<td class="num">${f1(Number(r.scores?.[c.key]))}</td>`).join('')}<td class="num">${r.reviewers} orang</td></tr>`).join('')}</tbody>
        </table></div>`
            )
            .join('')
        : emptyState('🏅', 'Belum ada hasil', 'Hasil muncul setelah admin menutup periode penilaian.')}
      <p class="muted small">Rata-rata dari semua rekan yang menilai Anda di client tersebut (skala 1–5, dengan bobot kriteria). Nama penilai tidak ditampilkan.</p>
    </section>`;
}

/* ---------- Tab: Rekap (admin) ---------- */

function renderRecap(el, state) {
  const cfg = kpi.config();
  const periods = [...new Set([cfg.period, ...cfg.closed, ...store.all('kpiReviews').map((r) => r.period)])].sort().reverse();
  state.period = periods.includes(state.period) ? state.period : cfg.period;
  const cls = clients.list().filter((c) => kpi.recap(state.period, c.id).length > 1 || state.client === c.id);
  const busiest = [...cls].sort((a, b) => kpi.reviewsIn(state.period, b.id).length - kpi.reviewsIn(state.period, a.id).length)[0];
  state.client = cls.some((c) => c.id === state.client) ? state.client : busiest?.id || '';
  const rows = state.client ? kpi.recap(state.period, state.client) : [];
  const lag = state.client ? kpi.laggards(state.period, state.client) : [];
  const got = rows.reduce((s, r) => s + r.got, 0);
  const exp = rows.reduce((s, r) => s + r.expected, 0);
  el.innerHTML = `
    <section class="card">
      <div class="toolbar-row">
        <select class="input input--sm" data-rp>${options(periods.map((p) => ({ k: p, l: kpi.periodLabel(p) + (kpi.isOpen(p) ? ' (dibuka)' : kpi.isClosed(p) ? ' (ditutup)' : '') })), state.period, { valueKey: 'k', labelKey: 'l' })}</select>
        <select class="input input--sm" data-rc>${options(cls, state.client, { valueKey: 'id', labelKey: (c) => `${c.code} — ${c.name}` })}</select>
        <span class="muted small mr-auto">masuk <b>${got}</b> dari ${exp} penilaian</span>
        <button class="btn btn--ghost btn--sm" data-xls>⬇ Excel</button>
      </div>
      ${rows.length
        ? `<div class="table-wrap"><table class="table table--stack">
          <thead><tr><th>Member</th><th>Nilai</th>${cfg.criteria.map((c) => `<th class="num">${esc(c.label)}</th>`).join('')}<th>Penilai</th><th></th></tr></thead>
          <tbody>${rows
            .map((r) => `<tr><td><div class="row gap-sm">${members.avatar(r.member, 26)}<b>${esc(r.member.name)}</b></div></td><td class="nowrap">${r.got ? bar(r.score) : '<span class="muted">belum ada</span>'}</td>${cfg.criteria.map((c) => `<td class="num">${f1(r.avg[c.key])}</td>`).join('')}<td>${badge(`${r.got}/${r.expected}`, r.got >= r.expected && r.expected ? 'green' : 'amber')}</td><td class="actions">${r.got ? `<button class="btn btn--ghost btn--sm" data-detail="${esc(r.member.id)}">Detail</button>` : ''}</td></tr>`)
            .join('')}</tbody></table></div>`
        : emptyState('📋', 'Belum ada data', 'Pilih client yang di-handle minimal 2 user.')}
      ${lag.length ? `<div class="alert alert--warn small">⏳ Belum selesai menilai: ${lag.map((x) => `<b>${esc(x.member.name)}</b> (${x.missing} rekan)`).join(', ')}.${kpi.isOpen(state.period) ? ' Mereka mendapat pengingat di pop-up reminder harian selama periode dibuka.' : ''}</div>` : ''}
      <p class="muted small">Nilai = rata-rata semua penilai per kriteria, lalu dihitung dengan bobot kriteria. Penilai seharusnya = rekan satu client yang menu KPI-nya aktif.</p>
    </section>`;
  const redraw = () => renderRecap(el, state);
  el.querySelector('[data-rp]').onchange = (e) => ((state.period = e.target.value), redraw());
  el.querySelector('[data-rc]')?.addEventListener('change', (e) => ((state.client = e.target.value), redraw()));
  el.querySelectorAll('[data-detail]').forEach((b) => (b.onclick = () => openDetail(rows.find((r) => r.member.id === b.dataset.detail), cfg.criteria)));
  el.querySelector('[data-xls]').onclick = () =>
    attempt(async () => {
      const wb = await excel.workbook();
      const per = (cid) => kpi.recap(state.period, cid).map((r) => ({ Client: clients.get(cid)?.code, Member: r.member.name, Nilai: Math.round(r.score * 100) / 100 || '', ...Object.fromEntries(cfg.criteria.map((c) => [c.label, Math.round(r.avg[c.key] * 100) / 100 || ''])), 'Penilai masuk': r.got, 'Penilai seharusnya': r.expected }));
      excel.addSheet(wb, 'Rekap KPI', cls.flatMap((c) => per(c.id)), { title: [`Rekap KPI — ${kpi.periodLabel(state.period)}`] });
      const notes = store.filter('kpiReviews', (r) => r.period === state.period).map((r) => ({ Client: clients.get(r.clientId)?.code, Penilai: members.get(r.reviewerId)?.name, Dinilai: members.get(r.revieweeId)?.name, ...Object.fromEntries(cfg.criteria.map((c) => [c.label, r.scores?.[c.key] || ''])), Catatan: r.note || '', Diubah: excel.toDate(r.updatedAt) }));
      excel.addSheet(wb, 'Detail penilaian', notes);
      excel.download(wb, `KPI-${state.period}.xlsx`);
    }, 'Excel diunduh');
}

function openDetail(r, crit) {
  openModal({
    title: `📋 ${r.member.name} — detail penilaian`,
    body: `
      <div class="table-wrap"><table class="table table--stack">
        <thead><tr><th>Penilai</th>${crit.map((c) => `<th class="num">${esc(c.label)}</th>`).join('')}<th>Catatan</th><th>Diubah</th></tr></thead>
        <tbody>${r.reviews.map((x) => `<tr><td><b>${esc(members.get(x.reviewerId)?.name || '-')}</b></td>${crit.map((c) => `<td class="num">${x.scores?.[c.key] || '-'}</td>`).join('')}<td>${esc(x.note || '')}</td><td class="nowrap">${esc(dateLabel(String(x.updatedAt || '').slice(0, 10)))}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="muted small">Hanya admin yang melihat nama penilai & catatan.</p>`,
  });
}

/* ---------- Tab: Pengaturan (admin) ---------- */

function renderSetting(el, refresh) {
  const cfg = kpi.config();
  const crit = cfg.criteria.map((c) => ({ ...c }));
  const draw = () => {
    const total = crit.reduce((s, c) => s + (Number(c.weight) || 0), 0);
    el.innerHTML = `
      <div class="grid grid--2">
        <section class="card">
          <div class="card__head"><h3>📅 Periode (semesteran)</h3></div>
          <p>Periode aktif: <b>${esc(kpi.periodLabel(cfg.period))}</b> ${cfg.open ? badge('🟢 Dibuka', 'green') : badge('Ditutup', 'gray')}</p>
          <div class="form">
            <label class="field"><span>Buka periode</span><select class="input" data-np>${options(kpi.periodChoices().map((p) => ({ k: p, l: kpi.periodLabel(p) + (cfg.closed.includes(p) ? ' (pernah ditutup)' : '') })), cfg.period, { valueKey: 'k', labelKey: 'l' })}</select></label>
            <div class="form-actions">
              ${cfg.open ? '<button class="btn btn--danger-ghost mr-auto" data-close-p>🔒 Tutup periode & simpan hasil</button>' : ''}
              <button class="btn btn--primary" data-open-p>${cfg.open ? 'Ganti periode' : '🟢 Buka periode'}</button>
            </div>
          </div>
          <p class="muted small">Selama dibuka, user yang menu KPI-nya aktif bisa menilai & mengubah penilaiannya. Saat ditutup, nilai dikunci dan setiap orang bisa melihat rata-rata nilainya sendiri di tab Hasil saya (tanpa nama penilai). Membuka lagi periode yang sudah ditutup akan menarik hasilnya sampai ditutup ulang.</p>
          <p class="muted small">Siapa yang melihat menu ini diatur di Pengaturan → User & Akses → kolom ⭐ KPI.</p>
        </section>
        <section class="card">
          <div class="card__head"><h3>🎯 Kriteria & bobot</h3><span class="small ${total === 100 ? 'muted' : 'text-red'}">Total ${total}%</span></div>
          <div class="kpi-cedit">${crit
            .map((c, i) => `<div class="kpi-cedit__row">
              <input class="input input--sm" data-cl="${i}" value="${esc(c.label)}" placeholder="Kriteria" maxlength="60" />
              <input class="input input--sm" data-cd="${i}" value="${esc(c.desc || '')}" placeholder="Keterangan singkat" maxlength="100" />
              <input class="input input--sm num" type="number" min="1" max="100" data-cw="${i}" value="${esc(c.weight)}" aria-label="Bobot %" />
              <button type="button" class="btn btn--icon btn--ghost btn--sm" data-cx="${i}" title="Hapus" ${crit.length <= 1 ? 'disabled' : ''}>✕</button>
            </div>`)
            .join('')}</div>
          <div class="form-actions"><button type="button" class="btn btn--ghost btn--sm mr-auto" data-cadd>+ Kriteria</button><button class="btn btn--primary btn--sm" data-csave>Simpan kriteria</button></div>
          <p class="muted small">Mengubah kriteria saat periode berjalan: nilai lama untuk kriteria yang dihapus tidak dihitung; kriteria baru perlu diisi ulang oleh penilai.</p>
        </section>
      </div>`;
    const sync = () =>
      crit.forEach((c, i) => {
        c.label = el.querySelector(`[data-cl="${i}"]`).value.trim();
        c.desc = el.querySelector(`[data-cd="${i}"]`).value.trim();
        c.weight = Number(el.querySelector(`[data-cw="${i}"]`).value) || 0;
      });
    el.querySelector('[data-cadd]').onclick = () => (sync(), crit.push({ key: 'k' + Date.now().toString(36), label: '', desc: '', weight: 10 }), draw());
    el.querySelectorAll('[data-cx]').forEach((b) => (b.onclick = () => (sync(), crit.splice(Number(b.dataset.cx), 1), draw())));
    el.querySelectorAll('[data-cw]').forEach((i) => (i.oninput = () => (sync(), (el.querySelector('.card__head .small').textContent = `Total ${crit.reduce((s, c) => s + c.weight, 0)}%`))));
    el.querySelector('[data-csave]').onclick = async () => {
      sync();
      if (crit.some((c) => !c.label)) return toast('Nama kriteria wajib diisi', 'error');
      if (crit.reduce((s, c) => s + c.weight, 0) !== 100) return toast('Total bobot harus 100%', 'error');
      if (await attempt(async () => (await kpi.saveConfig({ criteria: crit }), true), 'Kriteria disimpan')) refresh();
    };
    el.querySelector('[data-open-p]').onclick = async () => {
      const p = el.querySelector('[data-np]').value;
      if (cfg.closed.includes(p) && !(await confirmDialog(`${kpi.periodLabel(p)} sudah pernah ditutup. Buka lagi? Hasil yang sudah tampil ke member ditarik sampai periode ditutup ulang.`, { okText: 'Buka lagi' }))) return;
      if (await attempt(async () => (await kpi.openPeriod(p), true), `${kpi.periodLabel(p)} dibuka`)) refresh();
    };
    el.querySelector('[data-close-p]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Tutup ${kpi.periodLabel(cfg.period)}? Penilaian dikunci dan setiap orang bisa melihat rata-rata nilainya sendiri.`, { okText: 'Tutup periode' }))) return;
      const n = await attempt(() => kpi.closePeriod());
      if (n !== undefined) (toast(`Periode ditutup · ${n} hasil disimpan`), refresh());
    });
  };
  draw();
}

/* ---------- Halaman ---------- */

const recapState = { period: '', client: '' };

const page = {
  path: '/kpi',
  title: 'Penilaian KPI',
  watch: ['kpiReviews', 'kpiResults', 'members', 'clients', 'settings'],
  render(el, params = {}) {
    const admin = auth.isAdmin();
    const list = [
      ['nilai', '✍️ Nilai rekan'],
      ['hasil', '🏅 Hasil saya'],
      ...(admin ? [['rekap', '📋 Rekap'], ['atur', '⚙️ Pengaturan']] : []),
    ].filter(([k]) => !(admin && !kpi.eligible(auth.currentMember()) && k === 'hasil'));
    const tab = list.some(([k]) => k === params.tab) ? params.tab : admin && !kpi.eligible(auth.currentMember()) ? 'rekap' : list[0][0];
    el.innerHTML = `
      ${pageHeader({ title: 'Penilaian KPI', subtitle: 'Rekan satu client saling menilai, per semester', icon: '⭐' })}
      ${tabs(list, tab)}
      <div data-body></div>`;
    bindTabs(el, (k) => (location.hash = `#/kpi?tab=${k}`));
    const body = el.querySelector('[data-body]');
    if (!kpi.available()) return (body.innerHTML = missingNote());
    if (tab === 'nilai') renderReview(body);
    if (tab === 'hasil') renderMine(body);
    if (tab === 'rekap') renderRecap(body, recapState);
    if (tab === 'atur') renderSetting(body, () => page.render(el, params));
  },
};
export default page;
