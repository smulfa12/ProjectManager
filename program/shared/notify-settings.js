/**
 * Modal pengaturan notifikasi browser (dibuka dari kotak user di sidebar).
 */
import * as notify from '../../service/notify.service.js';
import { esc, openModal, toast } from '../../service/ui.service.js';

export function openNotifySettings(onChange = () => {}) {
  const modal = openModal({ title: '🔔 Notifikasi Browser', body: '<div data-nb></div>' });
  const box = modal.el.querySelector('[data-nb]');
  const draw = () => {
    const p = notify.prefs();
    const perm = notify.permission();
    const on = notify.active();
    const ios = /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches;
    box.innerHTML = `
      <p class="small">Status: ${
        perm === 'unsupported' ? '❌ Browser ini tidak mendukung notifikasi'
        : perm === 'denied' ? '🚫 Diblokir di browser — izinkan lewat ikon gembok di address bar, lalu muat ulang'
        : on ? '✅ Aktif di browser ini'
        : '🔕 Belum aktif'
      }</p>
      ${ios ? '<p class="small muted">iPhone/iPad: notifikasi hanya bisa setelah aplikasi ditambahkan ke Home Screen (Safari → Bagikan → Tambah ke Layar Utama), lalu dibuka dari ikon tersebut.</p>' : ''}
      <div class="check-grid">${notify.CATEGORIES.map((c) => `<label class="check"><input type="checkbox" data-cat="${c.key}" ${p[c.key] ? 'checked' : ''} /> ${c.icon} ${esc(c.label)}</label>`).join('')}</div>
      <p class="muted small">Notifikasi muncul selama aplikasi terbuka di salah satu tab, termasuk saat tab di belakang atau jendela diminimalkan. Bila tab sedang dilihat, cukup muncul toast. Saat browser ditutup, pengingat tetap dikirim lewat email harian. Pengaturan ini berlaku per browser / perangkat.</p>
      <div class="form-actions">
        ${on ? '<button class="btn btn--ghost btn--sm mr-auto" data-off>Matikan</button><button class="btn btn--ghost btn--sm" data-test>Kirim tes</button>' : ''}
        ${!on && perm !== 'unsupported' && perm !== 'denied' ? '<button class="btn btn--primary btn--sm" data-on>Aktifkan notifikasi</button>' : ''}
        <button class="btn btn--ghost btn--sm" data-close-n>Tutup</button>
      </div>`;
    box.querySelectorAll('[data-cat]').forEach((c) => c.addEventListener('change', () => notify.savePrefs({ ...notify.prefs(), [c.dataset.cat]: c.checked })));
    box.querySelector('[data-on]')?.addEventListener('click', async () => {
      try {
        await notify.enable();
        toast('Notifikasi browser aktif');
        await notify.test();
      } catch (err) {
        toast(err.message, 'error');
      }
      draw();
      onChange();
    });
    box.querySelector('[data-off]')?.addEventListener('click', () => {
      notify.disable();
      toast('Notifikasi browser dimatikan');
      draw();
      onChange();
    });
    box.querySelector('[data-test]')?.addEventListener('click', async () => {
      if (!(await notify.test())) toast('Notifikasi tidak bisa ditampilkan — cek izin browser / mode Jangan Ganggu', 'error');
    });
    box.querySelector('[data-close-n]').onclick = modal.close;
  };
  draw();
}
