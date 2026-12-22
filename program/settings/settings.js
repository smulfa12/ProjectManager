/**
 * Menu 7 — Setting (khusus Admin)
 *  7.1 User parameter: user & client yang di-handle
 *  + Master data, Reminder email, dan Data / koneksi.
 */
import * as master from '../../service/master.service.js';
import * as store from '../../service/store.service.js';
import * as auth from '../../service/auth.service.js';
import { loadDemo } from '../../service/demo.service.js';
import { esc, pageHeader, attempt, confirmDialog, toast, badge, emptyState } from '../../service/ui.service.js';
import { number, dateTimeLabel } from '../../service/format.service.js';
import { renderUsers } from './settings-users.js';
import { renderMaster } from './settings-master.js';
import * as backup from '../../service/backup.service.js';
import * as dbcheck from '../../service/dbcheck.service.js';
import { seg } from '../shared/hub.js';
import { renderClientSetting } from '../client/client-monitoring.js';
import { renderSlaEditor } from '../sla/sla-setting.js';
import sdlcPage from '../sdlc/sdlc-setting.js';
import reminderPage from '../reminder/reminder.js';


/** Jam WIB "07:30" → cron UTC hari kerja "30 0 * * 1-5". */
function cronOf(time) {
  const [h, m] = (time || '07:30').split(':').map(Number);
  return `${m || 0} ${(((h || 0) - 7) % 24 + 24) % 24} * * 1-5`;
}

function renderReminder(el) {
  const cfg = master.reminder();
  el.innerHTML = `
    <div class="grid grid--2">
      <section class="card">
        <div class="card__head"><h3>⏰ Pengaturan Reminder</h3></div>
        <form class="form" data-form>
          <label class="field check"><input type="checkbox" name="enabled" ${cfg.enabled ? 'checked' : ''} /> Kirim reminder otomatis setiap hari kerja</label>
          <div class="form-grid form-grid--2">
            <label class="field"><span>Jam kirim (WIB)</span><input class="input" type="time" name="time" value="${esc(cfg.time)}" /></label>
            <label class="field"><span>CC (pisahkan koma)</span><input class="input" name="cc" value="${esc(cfg.cc)}" placeholder="pm@perusahaan.com" /></label>
            <label class="field span-2"><span>URL aplikasi (tombol di email)</span><input class="input" name="appUrl" value="${esc(cfg.appUrl || location.href.split('#')[0])}" /></label>
          </div>
          <p class="muted small">Penerima diatur per user (Pengaturan → User & Akses → "Terima email reminder").</p>
          <div class="form-actions"><button class="btn btn--primary btn--sm">Simpan</button></div>
        </form>
      </section>
      <section class="card">
        <div class="card__head"><h3>🛠️ Setup pengiriman otomatis (sekali)</h3></div>
        <ol class="steps small">
          <li>Deploy Edge Function: <code>supabase functions deploy daily-reminder --no-verify-jwt</code> (file <code>service/functions/daily-reminder/index.ts</code>).</li>
          <li>Isi secret: <code>supabase secrets set RESEND_API_KEY=… MAIL_FROM="PM &lt;pm@domain.com&gt;" CRON_SECRET=…</code></li>
          <li>Aktifkan extension <b>pg_cron</b> & <b>pg_net</b>, lalu jalankan <code>service/database/002_reminder_cron.sql</code>.</li>
          <li>Jadwal cron untuk jam di samping: <code data-cron>${cronOf(cfg.time)}</code> (UTC). Ganti baris jadwal di SQL bila jam diubah.</li>
        </ol>
        <p class="muted small">Tombol "Kirim ke semua" di Pengaturan → Reminder → Reminder harian memakai Edge Function yang sama.</p>
      </section>
    </div>`;
  const form = el.querySelector('[data-form]');
  form.time.addEventListener('input', () => (el.querySelector('[data-cron]').textContent = cronOf(form.time.value)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await attempt(
      () => master.save('pm.reminder', { enabled: form.enabled.checked, time: form.time.value || '07:30', cc: form.cc.value.trim(), appUrl: form.appUrl.value.trim() }),
      'Pengaturan reminder disimpan'
    );
  });
}

function renderData(el, refresh) {
  const cloud = store.mode() === 'cloud';
  const count = (k) => store.all(k).length;
  el.innerHTML = `
    <div class="grid grid--2">
      <section class="card">
        <div class="card__head"><h3>🔌 Koneksi</h3></div>
        <dl class="dl">
          <dt>Mode</dt><dd>${cloud ? '☁️ Supabase (cloud, realtime)' : '💻 Lokal (data di browser ini)'}</dd>
          <dt>Login</dt><dd>${esc(auth.currentUser()?.email || '-')}</dd>
          <dt>Role</dt><dd>${esc(auth.roleLabel())}</dd>
          <dt>Data</dt><dd>${count('clients')} client · ${count('projects')} project · ${count('activities')} activity · ${count('members')} user</dd>
        </dl>
        <div class="form-actions"><button class="btn btn--ghost btn--sm" data-reload>↻ Muat ulang data</button></div>
      </section>
      <section class="card">
        <div class="card__head"><h3>💾 Backup data</h3></div>
        <p class="small">Unduh salinan <b>seluruh</b> data (semua tabel, termasuk history lama & Versioning Object) beserta pengaturan. Simpan file backup di tempat aman (mis. OneDrive / SharePoint tim), disarankan seminggu sekali.</p>
        <p class="small muted" data-last>${(() => {
          const l = backup.last();
          if (!l) return '⚠️ Belum pernah backup.';
          const days = Math.floor((Date.now() - new Date(l.at)) / 86400000);
          return `${days > 7 ? '⚠️ ' : '✅ '}Backup terakhir: ${esc(dateTimeLabel(l.at))} (${days} hari lalu) oleh ${esc(l.by || '-')} · ${number(l.rows || 0)} baris · ${l.kind === 'excel' ? 'Excel' : 'JSON'}`;
        })()}</p>
        <div class="form-actions">
          <span class="muted small mr-auto" data-progress></span>
          <button class="btn btn--ghost btn--sm" data-backup="excel">⬇ Excel (arsip)</button>
          <button class="btn btn--primary btn--sm" data-backup="json">⬇ Backup JSON</button>
        </div>
        ${auth.isAdmin() ? `<hr />
        <h4>♻️ Pulihkan dari backup (admin)</h4>
        <p class="small muted">Pilih file backup JSON. Data di file ditulis ulang sesuai ID; data yang tidak ada di file <b>tidak dihapus</b>.</p>
        <div class="row gap-sm"><input type="file" accept=".json,application/json" class="input input--sm" data-restore-file /></div>
        <div data-restore-preview></div>` : ''}
      </section>
      <section class="card">
        <div class="card__head"><h3>🧪 Data contoh</h3></div>
        <p class="small">Isi 3 client, 5 user, 8 project & 15 activity contoh untuk mencoba semua menu.${cloud ? ' Data akan disimpan ke database Supabase.' : ''}</p>
        <div class="form-actions">
          ${cloud ? '' : '<button class="btn btn--danger-ghost btn--sm mr-auto" data-reset>Hapus semua data lokal</button>'}
          <button class="btn btn--primary btn--sm" data-demo>Isi data contoh</button>
        </div>
      </section>
    </div>`;
  const prog = el.querySelector('[data-progress]');
  el.querySelectorAll('[data-backup]').forEach((b) =>
    b.addEventListener('click', async () => {
      b.disabled = true;
      const fn = b.dataset.backup === 'excel' ? backup.downloadExcel : backup.downloadJson;
      const counts = await attempt(() => fn((t) => (prog.textContent = `Mengambil ${t}…`)));
      prog.textContent = '';
      b.disabled = false;
      if (counts) {
        toast(`Backup diunduh: ${number(Object.values(counts).reduce((s, n) => s + n, 0))} baris`);
        refresh();
      }
    })
  );
  el.querySelector('[data-restore-file]')?.addEventListener('change', async (e) => {
    const box = el.querySelector('[data-restore-preview]');
    const file = e.target.files[0];
    if (!file) return (box.innerHTML = '');
    const data = await attempt(() => backup.readFile(file));
    if (!data) return (box.innerHTML = '');
    const keys = Object.keys(data.tables).filter((k) => (data.tables[k] || []).length);
    box.innerHTML = `
      <p class="small">Backup <b>${esc(dateTimeLabel(data.createdAt))}</b> oleh ${esc(data.by || '-')} (versi ${esc(data.version || '-')}). Pilih yang dipulihkan:</p>
      <div class="chips">${keys.map((k) => `<label class="chip"><input type="checkbox" data-rk="${esc(k)}" checked /> ${esc(backup.labelOf(k))} <small>${number(data.tables[k].length)}</small></label>`).join('')}
        <label class="chip"><input type="checkbox" data-rset checked /> Pengaturan <small>${number(Object.keys(data.settings || {}).length)}</small></label></div>
      <div class="form-actions"><button class="btn btn--danger-ghost btn--sm" data-restore>♻️ Pulihkan</button></div>`;
    box.querySelector('[data-restore]').onclick = async () => {
      const sel = [...box.querySelectorAll('[data-rk]:checked')].map((x) => x.dataset.rk);
      if (!(await confirmDialog(`Pulihkan ${sel.length} tabel dari backup ${dateTimeLabel(data.createdAt)}? Data dengan ID yang sama akan ditimpa isi backup.`, { okText: 'Pulihkan', danger: true }))) return;
      const res = await attempt(() => backup.restore(data, { keys: sel, settings: box.querySelector('[data-rset]').checked, onProgress: (t, n) => (box.querySelector('[data-restore]').textContent = `Memulihkan ${t} (${n})…`) }));
      if (res) {
        toast(`Dipulihkan: ${Object.entries(res).map(([k, n]) => `${backup.labelOf(k)} ${n}`).join(', ') || 'pengaturan'}`);
        refresh();
      }
    };
  });
  el.querySelector('[data-reload]').onclick = async () => {
    await attempt(() => auth.reload(), 'Data dimuat ulang');
    refresh();
  };
  el.querySelector('[data-demo]').onclick = async () => {
    if (!(await confirmDialog('Isi data contoh? Data contoh dengan ID yang sama akan ditimpa.'))) return;
    await attempt(loadDemo, 'Data contoh dimuat');
    refresh();
  };
  el.querySelector('[data-reset]')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Hapus SEMUA data lokal di browser ini?', { okText: 'Hapus', danger: true }))) return;
    store.resetLocal();
    refresh();
  });
}

/** Tab Database: migrasi mana yang sudah / belum dijalankan. */
async function renderDatabase(el) {
  el.innerHTML = '<section class="card"><p class="muted">⏳ Mengecek database…</p></section>';
  const rows = await dbcheck.checkAll().catch((err) => {
    el.innerHTML = `<section class="card">${emptyState('⚠️', 'Gagal mengecek database', esc(err.message))}</section>`;
    return null;
  });
  if (!rows) return;
  const miss = rows.filter((r) => r.ok === false);
  el.innerHTML = `
    <section class="card">
      <div class="card__head"><h3>🩺 Status migrasi database</h3><button class="btn btn--ghost btn--sm" data-recheck>↻ Cek ulang</button></div>
      <p class="small">${miss.length ? `⚠️ <b>${miss.length} migrasi belum dijalankan</b>: ${miss.map((r) => r.no).join(', ')}. Jalankan file-nya berurutan di Supabase → SQL Editor → New query → paste → Run.` : '✅ Semua migrasi sudah dijalankan.'}</p>
      <div class="table-wrap"><table class="table table--compact">
        <thead><tr><th>No</th><th>Migrasi</th><th>File</th><th>Status</th></tr></thead>
        <tbody>${rows
          .map((r) => `<tr><td>${esc(r.no)}</td><td>${esc(r.label)}${r.detail ? `<br /><small class="muted">${esc(r.detail)}</small>` : ''}</td><td class="small mono">${esc(dbcheck.fileOf(r.no))}</td><td>${r.ok ? badge('Sudah', 'green') : r.ok === false ? badge('Belum dijalankan', 'red') : badge('Tidak bisa dicek', 'gray')}</td></tr>`)
          .join('')}</tbody>
      </table></div>
      <p class="muted small">Migrasi 001–004, 006, 009, 010 adalah dasar / data dan tidak dicek di sini. Mode lokal selalu dianggap lengkap.</p>
    </section>`;
  el.querySelector('[data-recheck]').onclick = () => renderDatabase(el);
}

/** Sub-menu kiri: [kelompok, [[key, label, pil?]]] */
const GROUPS = [
  ['Organisasi', [
    ['users', '👥 User & Akses'],
    ['clients', '🏦 Client, Harga & Kontrak', [['price', '💲 Harga per mandays'], ['free', '🎁 Free mandays & waived'], ['maintenance', '💼 Maintenance & amortisasi']]],
  ]],
  ['Aturan kerja', [
    ['master', '🗂️ Master Data & Libur'],
    ['sla', '⏱️ SLA PRL'],
    ['sdlc', '🧭 Tahapan SDLC'],
  ]],
  ['Sistem', [
    ['reminder', '⏰ Reminder', [['daily', '👀 Reminder harian'], ['email', '✉ Email otomatis']]],
    ['data', '💾 Data, Backup & Database', [['backup', '💾 Backup & restore'], ['database', '🩺 Database']]],
  ]],
];
const SECTIONS = GROUPS.flatMap(([, list]) => list);
// alamat lama (#/settings?tab=database / reminder) tetap jalan
const OLD = { database: ['data', 'database'], reminder: ['reminder', 'email'] };

export default {
  path: '/settings',
  title: 'Pengaturan',
  render(el, params) {
    let [tab, sub] = OLD[params.tab] && !params.sub ? OLD[params.tab] : [params.tab, params.sub];
    const sec = SECTIONS.find(([k]) => k === tab) || SECTIONS[0];
    tab = sec[0];
    const pills = sec[2];
    if (pills && !pills.some(([k]) => k === sub)) sub = pills[0][0];
    const url = (t, s) => `#/settings?tab=${t}${s ? '&sub=' + s : ''}`;
    el.innerHTML = `
      ${pageHeader({ title: 'Pengaturan', subtitle: 'User, client, aturan kerja, reminder & data — khusus admin', icon: '⚙️' })}
      <div class="set-layout">
        <nav class="set-nav" aria-label="Bagian pengaturan">${GROUPS.map(([g, list]) => `
          <div class="set-nav__group">${esc(g)}</div>
          ${list.map(([k, label]) => `<a href="${url(k)}" class="${k === tab ? 'is-on' : ''}">${label}</a>`).join('')}`).join('')}
        </nav>
        <div class="set-main">
          ${pills ? `<div class="toolbar-row">${seg(pills, sub, 'data-sub')}</div>` : ''}
          <div class="hub__body" data-body></div>
        </div>
      </div>`;
    el.querySelectorAll('[data-sub]').forEach((b) => (b.onclick = () => (location.hash = url(tab, b.dataset.sub))));
    el.querySelector('.set-nav .is-on')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    const body = el.querySelector('[data-body]');
    if (tab === 'users') renderUsers(body);
    if (tab === 'clients') renderClientSetting(body, sub);
    if (tab === 'master') renderMaster(body);
    if (tab === 'sla') renderSlaEditor(body, { clientId: params.client || '', onClient: (id) => history.replaceState(null, '', `${url('sla')}${id ? '&client=' + encodeURIComponent(id) : ''}`) });
    if (tab === 'sdlc') return sdlcPage.render(body, { ...params, url: (id) => `${url('sdlc')}${id ? '&client=' + encodeURIComponent(id) : ''}` });
    if (tab === 'reminder') return sub === 'email' ? renderReminder(body) : reminderPage.render(body, params);
    if (tab === 'data') return sub === 'database' ? renderDatabase(body) : (function again() { renderData(body, again); })();
  },
};
