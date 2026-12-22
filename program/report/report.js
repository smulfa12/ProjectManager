/**
 * Menu — Laporan (Excel)
 *  1. Laporan Progress Project & PRL
 *  2. Laporan SLA
 *  3. Laporan Jira Live / Closed (berubah status dalam periode)
 *  4. Laporan PPT — isi template PowerPoint kantor (penanda {{...}}) dengan data laporan
 *  3. Tab Laporan Aktivitas (per user) — lihat program/activity-report
 * Data mengikuti client yang di-handle user & filter di halaman ini.
 */
import * as report from '../../service/report.service.js';
import * as clients from '../../service/client.service.js';
import * as ppt from '../../service/ppt.service.js';
import * as master from '../../service/master.service.js';
import { pageHeader, options, toast, esc, openModal, tabs, bindTabs } from '../../service/ui.service.js';
import { renderActivityReport } from '../activity-report/activity-report.js';
import { number, periodRange } from '../../service/format.service.js';
import * as store from '../../service/store.service.js';

const KEY = 'pm.report';
const COLS_KEY = (kind) => `pm.report.cols.${kind}`;

/** Pilihan sheet & kolom tersimpan di browser ini: { [sheet]: false | string[] } */
function loadChoice(kind) {
  try {
    return JSON.parse(localStorage.getItem(COLS_KEY(kind))) || {};
  } catch {
    return {};
  }
}
function saveChoice(kind, choice) {
  try {
    localStorage.setItem(COLS_KEY(kind), JSON.stringify(choice));
  } catch { /* abaikan */ }
}

/** Ringkasan pilihan, mis. "4 sheet · 52 dari 80 kolom". */
function choiceSummary(kind) {
  const choice = loadChoice(kind);
  const list = report.sheets(kind);
  const on = list.filter((sh) => choice[sh.name] !== false);
  const total = on.reduce((s, sh) => s + sh.columns.length, 0);
  const picked = on.reduce((s, sh) => s + (Array.isArray(choice[sh.name]) ? sh.columns.filter((c) => sh.key.includes(c) || choice[sh.name].includes(c)).length : sh.columns.length), 0);
  return `${on.length} dari ${list.length} sheet · ${picked === total ? 'semua kolom' : `${picked} dari ${total} kolom`}`;
}

/** Jendela pilih sheet & kolom. */
function openColumnPicker(kind, title, onDone) {
  const list = report.sheets(kind);
  const choice = loadChoice(kind);
  const modal = openModal({
    title: `Pilih kolom — ${title}`,
    wide: true,
    body: `
      <p class="muted small">Centang sheet & kolom yang ingin dimasukkan ke Excel. Kolom kunci (🔒) selalu ikut. Pilihan tersimpan di browser ini.</p>
      <div class="col-picker">
        ${list
          .map((sh, si) => {
            const sel = Array.isArray(choice[sh.name]) ? choice[sh.name] : sh.columns;
            return `
            <fieldset class="col-sheet" data-sheet="${si}">
              <legend><label class="check"><input type="checkbox" data-sheet-on ${choice[sh.name] !== false ? 'checked' : ''} /> <b>${esc(sh.name)}</b></label>
                <span class="col-sheet__tools"><button type="button" class="btn btn--ghost btn--sm" data-all>Semua</button><button type="button" class="btn btn--ghost btn--sm" data-none>Kosongkan</button></span></legend>
              <div class="check-grid col-grid">
                ${sh.columns
                  .map((c) => {
                    const locked = sh.key.includes(c);
                    return `<label class="check small"><input type="checkbox" data-col="${esc(c)}" ${locked || sel.includes(c) ? 'checked' : ''} ${locked ? 'disabled' : ''} /> ${locked ? '🔒 ' : ''}${esc(c)}</label>`;
                  })
                  .join('')}
              </div>
            </fieldset>`;
          })
          .join('')}
      </div>
      <div class="form-actions">
        <button class="btn btn--ghost mr-auto" data-reset>Kembalikan semua kolom</button>
        <button class="btn btn--ghost" data-cancel>Batal</button>
        <button class="btn btn--primary" data-save>Simpan pilihan</button>
      </div>`,
  });
  const el = modal.el;
  const sync = (fs) => fs.classList.toggle('is-off', !fs.querySelector('[data-sheet-on]').checked);
  el.querySelectorAll('.col-sheet').forEach((fs) => {
    sync(fs);
    fs.querySelector('[data-sheet-on]').addEventListener('change', () => sync(fs));
    fs.querySelector('[data-all]').onclick = () => fs.querySelectorAll('[data-col]:not(:disabled)').forEach((c) => (c.checked = true));
    fs.querySelector('[data-none]').onclick = () => fs.querySelectorAll('[data-col]:not(:disabled)').forEach((c) => (c.checked = false));
  });
  el.querySelector('[data-cancel]').onclick = modal.close;
  el.querySelector('[data-reset]').onclick = () => {
    saveChoice(kind, {});
    modal.close();
    onDone();
  };
  el.querySelector('[data-save]').onclick = () => {
    const next = {};
    el.querySelectorAll('.col-sheet').forEach((fs) => {
      const sh = list[Number(fs.dataset.sheet)];
      if (!fs.querySelector('[data-sheet-on]').checked) return (next[sh.name] = false);
      const cols = [...fs.querySelectorAll('[data-col]:checked')].map((c) => c.dataset.col);
      if (cols.length < sh.columns.length) next[sh.name] = cols;
    });
    if (list.every((sh) => next[sh.name] === false)) return toast('Pilih minimal satu sheet', 'error');
    saveChoice(kind, next);
    modal.close();
    onDone();
  };
}

export default {
  path: '/report-old',
  title: 'Laporan',
  autoRefresh: false,
  render(el, params = {}) {
    const tab = params.tab === 'aktivitas' ? 'aktivitas' : 'excel';
    el.innerHTML = `
      ${params.embedded ? '' : pageHeader({ title: 'Laporan', subtitle: 'Laporan Excel & laporan aktivitas per user', icon: '📑' })}
      ${params.embedded ? '' : tabs([['excel', '📑 Laporan Excel'], ['aktivitas', '🧾 Laporan Aktivitas']], tab)}
      <div data-tab-body></div>`;
    const box = el.querySelector('[data-tab-body]');
    const show = (t) => {
      if (!params.embedded) history.replaceState(null, '', `#/report${t === 'aktivitas' ? '?tab=aktivitas' : ''}`);
      if (t === 'aktivitas') renderActivityReport(box, params);
      else renderExcel(box);
    };
    bindTabs(el, show);
    show(tab);
  },
};

/** Tab Laporan Excel: Progress Project & PRL, SLA. */
function renderExcel(el) {
  {
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    } catch { /* abaikan */ }
    const year = periodRange('this-year');
    const f = { clientId: '', from: year.from, to: year.to, scope: '', ...saved };
    const liveSel = new Set(Array.isArray(saved.liveStatuses) && saved.liveStatuses.length ? saved.liveStatuses : report.defaultLiveStatuses());

    el.innerHTML = `
      <form class="card meeting-bar" data-filter>
        <label class="field"><span>Client</span><select class="input input--sm" name="clientId">${options(clients.list(), f.clientId, { valueKey: 'id', labelKey: 'name', empty: 'Semua client' })}</select></label>
        <label class="field"><span>Periode dari</span><input class="input input--sm" type="date" name="from" value="${esc(f.from)}" /></label>
        <label class="field"><span>s/d</span><input class="input input--sm" type="date" name="to" value="${esc(f.to)}" /></label>
        <label class="field"><span>Status</span><select class="input input--sm" name="scope"><option value="">Semua</option><option value="open" ${f.scope === 'open' ? 'selected' : ''}>Belum selesai saja</option></select></label>
        <label class="field"><span>Tanggal PRL</span><select class="input input--sm" name="prlBasis"><option value="">Waktu Lapor</option><option value="submit" ${f.prlBasis === 'submit' ? 'selected' : ''}>Tanggal Submit (SIT selesai)</option></select></label>
        <div class="chips report-presets">
          ${[['this-month', 'Bulan ini'], ['3-months', '3 bulan'], ['this-year', 'Tahun ini'], ['all', 'Semua']].map(([k, l]) => `<button type="button" class="chip" data-preset="${k}">${l}</button>`).join('')}
        </div>
      </form>
      <p class="muted small" data-basis-note>Periode berdasarkan Date project (PRL: ${f.prlBasis === 'submit' ? 'Tanggal Submit / SIT selesai — PRL yang belum SIT tidak ikut' : 'Waktu Lapor'}). History Update di laporan progress mengikuti periode yang sama.</p>
      <div class="grid grid--2">
        <section class="card report-card">
          <div class="report-card__icon">📊</div>
          <h3>Laporan Progress Project & PRL</h3>
          <p class="muted small">Sheet: Ringkasan per client · Per Status · Project & CR (target, status, progress, mandays, TCV, BAST, update terakhir) · PRL (prioritas & SLA) · History Update.</p>
          <p class="small" data-count-progress></p>
          <p class="small muted">📋 <span data-cols="progress"></span></p>
          <div class="row gap-sm"><button class="btn btn--primary" data-dl="progress">⬇ Download Excel</button><button class="btn btn--ghost" data-pick="progress">⚙️ Pilih kolom</button></div>
        </section>
        <section class="card report-card">
          <div class="report-card__icon">⏱️</div>
          <h3>Laporan SLA</h3>
          <p class="muted small">Sheet: Ringkasan SLA per client × prioritas (tercapai, terlambat, lewat SLA, % tercapai) untuk solusi sementara & permanen · Detail SLA per PRL · Ketentuan SLA.</p>
          <p class="small" data-count-sla></p>
          <p class="small muted">📋 <span data-cols="sla"></span></p>
          <div class="row gap-sm"><button class="btn btn--primary" data-dl="sla">⬇ Download Excel</button><button class="btn btn--ghost" data-pick="sla">⚙️ Pilih kolom</button></div>
        </section>
        <section class="card report-card">
          <div class="report-card__icon">🚀</div>
          <h3>Laporan Jira Live / Closed</h3>
          <p class="muted small">Jira yang <b>berubah status</b> menjadi status di bawah selama periode (tanggal dari History Update; tanpa history memakai Selesai Aktual). Sheet: Ringkasan per client · Daftar Jira (1 baris per Jira: status awal → status akhir & alurnya, tanggal berubah, oleh). Filter Status di atas tidak dipakai.</p>
          <div class="chips" data-live-status>
            ${report.liveStatusChoices().map((n) => `<label class="chip check small"><input type="checkbox" value="${esc(n)}" ${liveSel.has(n) ? 'checked' : ''} /> ${esc(n)}</label>`).join('')}
          </div>
          <p class="small" data-count-live></p>
          <p class="small muted">📋 <span data-cols="live"></span></p>
          <div class="row gap-sm"><button class="btn btn--primary" data-dl="live">⬇ Download Excel</button><button class="btn btn--ghost" data-pick="live">⚙️ Pilih kolom</button></div>
        </section>
        <section class="card report-card">
          <div class="report-card__icon">📽️</div>
          <h3>Laporan PPT</h3>
          <p class="muted small">Isi template PowerPoint kantor dengan data sesuai filter di atas. Pasang <b>penanda</b> seperti <code>{{client}}</code> atau <code>{{project.nama}}</code> di template; tabel yang panjang otomatis lanjut ke slide berikutnya. Jira Live / Closed memakai status yang dicentang di kartu sebelah.</p>
          <p class="small" data-ppt-tpl></p>
          <div class="row gap-sm wrap ppt-opts">
            <label class="field ppt-rows"><span>Maks baris tabel per slide</span><input class="input input--sm num" type="number" min="1" max="40" data-ppt-rows value="${esc(f.pptRows || 10)}" /></label>
            <label class="check small" title="Slide bertanda {{per_client}} diulang untuk tiap client (hanya saat Semua client)"><input type="checkbox" data-ppt-breakdown ${f.pptBreakdown === false ? '' : 'checked'} /> Breakdown per client (saat Semua client)</label>
            <label class="check small" title="Slide ber-penanda {{status=…}} tanpa tiket & slide Need Attention tanpa catatan tidak dimasukkan"><input type="checkbox" data-ppt-skip ${f.pptSkipEmpty === false ? '' : 'checked'} /> Lewati slide status / Need Attention yang kosong</label>
            <label class="check small" title="Daftar {{live.*}} dan slide {{status=Live, Closed}} hanya berisi tiket yang Live / Closed dalam 1 bulan terakhir (dihitung mundur dari akhir periode)"><input type="checkbox" data-ppt-recent ${f.pptRecent === false ? '' : 'checked'} /> Slide Live / Closed hanya 1 bulan terakhir</label>
          </div>
          <div class="row gap-sm wrap">
            <button class="btn btn--primary" data-ppt-dl>⬇ Download PPT</button>
            <label class="btn btn--ghost">📤 Pilih template<input type="file" accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" data-ppt-file hidden /></label>
            <button class="btn btn--ghost" data-ppt-keys>🏷️ Daftar penanda</button>
            <a class="btn btn--ghost" href="style/assets/contoh-template-laporan.pptx" download>⬇ Contoh template</a>
          </div>
        </section>
      </div>`;

    const form = el.querySelector('[data-filter]');
    const refresh = () => {
      Object.assign(f, Object.fromEntries(new FormData(form).entries()));
      sessionStorage.setItem(KEY, JSON.stringify(f));
      el.querySelector('[data-basis-note]').firstChild.textContent = `Periode berdasarkan Date project (PRL: ${f.prlBasis === 'submit' ? 'Tanggal Submit / SIT selesai — PRL yang belum SIT tidak ikut' : 'Waktu Lapor'}).`;
      const c = report.counts(f);
      el.querySelector('[data-count-progress]').innerHTML = `<b>${number(c.total)}</b> tiket: ${number(c.cr)} project/CR · ${number(c.prl)} PRL`;
      el.querySelector('[data-count-sla]').innerHTML = `<b>${number(c.prl)}</b> PRL · ${number(c.prlWithSla)} sudah punya prioritas & SLA`;
      f.liveStatuses = [...liveSel];
      sessionStorage.setItem(KEY, JSON.stringify(f));
      const live = liveSel.size ? report.liveChanges({ ...f, statuses: f.liveStatuses }) : [];
      const per = f.liveStatuses.map((n) => `${number(live.filter((x) => x.to === n).length)} ${esc(n)}`).join(' · ');
      el.querySelector('[data-count-live]').innerHTML = liveSel.size ? `<b>${number(live.length)}</b> Jira${per ? ` · ${per}` : ''}` : '<span class="text-red">Pilih minimal satu status</span>';
    };
    form.addEventListener('change', refresh);
    el.querySelectorAll('[data-live-status] input').forEach((c) =>
      c.addEventListener('change', () => {
        c.checked ? liveSel.add(c.value) : liveSel.delete(c.value);
        refresh();
      })
    );
    form.querySelectorAll('[data-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        const r = periodRange(b.dataset.preset);
        form.from.value = r.from;
        form.to.value = r.to;
        refresh();
      })
    );
    el.querySelectorAll('[data-dl]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const label = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Membuat file…';
        try {
          const kind = btn.dataset.dl;
          await store.ensureFull('history', f.from || '');
          if (kind === 'live' && !liveSel.size) throw new Error('Pilih minimal satu status (Live / Closed)');
          const res =
            kind === 'progress' ? await report.progressReport({ ...f }, loadChoice(kind))
            : kind === 'live' ? await report.liveReport({ ...f, statuses: [...liveSel] }, loadChoice(kind))
            : await report.slaReport({ ...f }, loadChoice(kind));
          toast(kind === 'progress' ? `Laporan dibuat: ${res.cr} project/CR, ${res.prl} PRL` : kind === 'live' ? `Laporan Jira dibuat: ${res.total} baris` : `Laporan SLA dibuat: ${res.prl} PRL`);
        } catch (err) {
          console.error(err);
          toast(err.message || 'Gagal membuat laporan', 'error');
        }
        btn.disabled = false;
        btn.textContent = label;
      })
    );
    // ----- Laporan PPT -----
    const tplInfo = async () => {
      const t = await ppt.getTemplate();
      el.querySelector('[data-ppt-tpl]').innerHTML = t
        ? `📄 Template: <b>${esc(t.name)}</b> <span class="muted">· tersimpan di browser ini ${new Date(t.savedAt).toLocaleDateString('id-ID')}</span> <button class="btn btn--ghost btn--sm" data-ppt-clear>✕ Hapus</button>`
        : '📄 Template: <b>contoh template</b> <span class="muted">(belum pilih template sendiri)</span>';
      el.querySelector('[data-ppt-clear]')?.addEventListener('click', async () => {
        await ppt.removeTemplate();
        tplInfo();
      });
    };
    tplInfo();
    el.querySelector('[data-ppt-file]').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (!/\.pptx$/i.test(file.name)) return toast('Pilih file .pptx (PowerPoint)', 'error');
      await ppt.saveTemplate(file);
      toast('Template disimpan di browser ini');
      tplInfo();
    });
    el.querySelector('[data-ppt-rows]').addEventListener('change', (e) => {
      f.pptRows = Math.max(1, Math.min(40, Number(e.target.value) || 10));
      sessionStorage.setItem(KEY, JSON.stringify(f));
    });
    el.querySelector('[data-ppt-breakdown]').addEventListener('change', (e) => {
      f.pptBreakdown = e.target.checked;
      sessionStorage.setItem(KEY, JSON.stringify(f));
    });
    el.querySelector('[data-ppt-skip]').addEventListener('change', (e) => {
      f.pptSkipEmpty = e.target.checked;
      sessionStorage.setItem(KEY, JSON.stringify(f));
    });
    el.querySelector('[data-ppt-recent]').addEventListener('change', (e) => {
      f.pptRecent = e.target.checked;
      sessionStorage.setItem(KEY, JSON.stringify(f));
    });
    el.querySelector('[data-ppt-keys]').addEventListener('click', openKeys);
    el.querySelector('[data-ppt-dl]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Membuat file…';
      try {
        await store.ensureFull('history', f.from || '');
        const t = await ppt.getTemplate();
        const data = t ? t.data : await (await fetch('style/assets/contoh-template-laporan.pptx')).arrayBuffer();
        const res = await ppt.render(data, ppt.buildData({ ...f }, [...liveSel], { recentMonths: f.pptRecent === false ? 0 : 1 }), { maxRows: Number(f.pptRows) || 10, breakdown: f.pptBreakdown !== false, skipEmpty: f.pptSkipEmpty !== false });
        ppt.download(res.blob, ppt.fileName(f));
        toast(`PPT dibuat: ${res.pages} slide`);
      } catch (err) {
        console.error(err);
        toast(err.message || 'Gagal membuat PPT', 'error');
      }
      btn.disabled = false;
      btn.textContent = label;
    });

    const showCols = () => el.querySelectorAll('[data-cols]').forEach((s) => (s.textContent = choiceSummary(s.dataset.cols)));
    el.querySelectorAll('[data-pick]').forEach((b) =>
      b.addEventListener('click', () => openColumnPicker(b.dataset.pick, { progress: 'Laporan Progress Project & PRL', sla: 'Laporan SLA', live: 'Laporan Jira Live / Closed' }[b.dataset.pick], showCols))
    );
    showCols();
    refresh();
  }
}

/** Jendela daftar penanda template PPT (klik = salin). */
function openKeys() {
  const chip = (k) => `<button type="button" class="chip ppt-key" data-key="${esc(k)}" title="Klik untuk menyalin">${esc(k)}</button>`;
  const modal = openModal({
    title: '🏷️ Daftar penanda template PPT',
    wide: true,
    body: `
      <p class="small">Ketik penanda di kotak teks / tabel template PowerPoint (klik penanda untuk menyalin):</p>
      <ul class="small ppt-help">
        <li><b>Nilai tunggal</b> — di mana saja, mis. judul: <code>Laporan {{client}} periode {{periode}}</code></li>
        <li><b>Tabel</b> — buat tabel dengan baris judul + <b>satu baris contoh</b> berisi penanda list, mis. <code>{{project.jira}}</code> | <code>{{project.nama}}</code> | <code>{{project.status}}</code>. Baris itu diulang untuk setiap data; bila lebih dari "maks baris per slide", slide digandakan otomatis.</li>
        <li><b>Daftar / bullet</b> — satu paragraf berisi penanda list (di luar tabel), mis. <code>{{update.tanggal}} — {{update.jira}}: {{update.isi}}</code>, diulang per data.</li>
        <li><b>Breakdown per client</b> — ketik <code>{{per_client}}</code> di slide mana saja (mis. pojok slide). Saat filter <b>Semua client</b>, slide itu diulang untuk tiap client dan semua penanda di dalamnya berisi data client tersebut. Teks <code>{{per_client}}</code> hilang di hasil. Untuk tabel antar client pakai list <code>{{client.*}}</code>.</li>
        <li><b>Slide per status</b> — ketik <code>{{status=Under Development, SIT}}</code> di slide: tabel/daftar project, PRL & update di slide itu hanya tiket dengan status tersebut. Kata yang sama persis dengan nama status dipakai persis (<code>Live</code> = Live saja), selain itu semua status yang mengandung kata itu (<code>UAT</code> = UAT In Progress, Waiting UAT, …). Judul bisa pakai <code>{{status_filter}}</code> & <code>{{jumlah_prl}}</code>.<br><span class="muted">Status saat ini: ${master.statusNames().map((n) => `<code>${esc(n)}</code>`).join(' ')}</span></li>
        <li><b>Logo client</b> — sisipkan gambar apa saja sebagai tempat logo, klik kanan → <i>Edit Alt Text</i> → isi <code>{{logo}}</code>. Gambar itu diganti logo client (di slide per client atau saat filter 1 client), ukurannya menyesuaikan kotak gambar. Client tanpa logo → gambar dihapus. Logo di-upload di menu Client → Edit client.</li>
        <li>Satu baris tabel / paragraf hanya untuk satu list. Penanda yang salah ketik dibiarkan apa adanya, jadi mudah dicek.</li>
      </ul>
      <h4>Nilai tunggal</h4>
      <div class="ppt-keys">${Object.entries(ppt.SCALARS).map(([k, d]) => `<div>${chip(`{{${k}}}`)} <span class="muted small">${esc(d)}</span></div>`).join('')}</div>
      ${Object.entries(ppt.LISTS).map(([name, l]) => `<h4>List: ${esc(l.label)}</h4><div class="chips">${l.fields.map((x) => chip(`{{${name}.${x}}}`)).join('')}</div>`).join('')}
      <div class="form-actions"><button class="btn btn--primary" data-close-k>Tutup</button></div>`,
  });
  modal.el.querySelector('[data-close-k]').onclick = modal.close;
  modal.el.querySelectorAll('[data-key]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.key);
        toast(`Disalin: ${b.dataset.key}`);
      } catch {
        toast(b.dataset.key);
      }
    })
  );
}
