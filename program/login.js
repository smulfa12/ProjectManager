/**
 * Halaman Login (Supabase Auth) + Lupa password + Buat password baru.
 *  - Akun dibuat admin di dashboard Supabase → Authentication → Users.
 *  - Lupa password: email berisi link (dikirim lewat SMTP Supabase) → kembali ke aplikasi →
 *    halaman /reset-password untuk membuat password baru (deteksi link di app.js).
 */
import { esc, toast } from '../service/ui.service.js';
import * as auth from '../service/auth.service.js';
import { navigate } from '../service/router.service.js';
import { APP_VERSION } from '../service/version.service.js';

export const LOGIN_MSG_KEY = 'pm.login.msg';

const ERRORS = {
  'Invalid login credentials': 'Email atau password salah',
  'Email not confirmed': 'Email belum dikonfirmasi',
  'New password should be different from the old password.': 'Password baru harus berbeda dari password lama',
};
const errText = (err, fallback) => {
  const m = err?.message || '';
  if (/only request this after|rate limit/i.test(m)) return 'Terlalu sering meminta link. Tunggu sebentar lalu coba lagi.';
  return ERRORS[m] || (navigator.onLine ? m || fallback : 'Tidak ada koneksi internet');
};

const ICON = {
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  chart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>',
};

const emailField = (name = 'email') => `
  <label class="field"><span>Email</span>
    <span class="login__input">${ICON.mail}<input type="email" name="${name}" autocomplete="username" required placeholder="nama@perusahaan.com" /></span>
  </label>`;
const passField = (name, label, extra = '', autocomplete = 'current-password') => `
  <label class="field"><span class="login__label">${label}${extra}</span>
    <span class="login__input">${ICON.lock}<input type="password" name="${name}" autocomplete="${autocomplete}" required placeholder="••••••••" />
      <button type="button" class="login__eye" data-eye aria-label="Tampilkan password" aria-pressed="false">${ICON.eye}</button></span>
  </label>`;

/** Kerangka Opsi B: kartu form di kiri, ilustrasi di kanan. */
const shell = (cardHtml) => `
  <div class="login">
    <section class="login__card">
      <div class="login__brand">
        <img src="style/assets/icon.svg" alt="" width="44" height="44" />
        <div><b>Project Manager</b><span>Workload &amp; Activity</span></div>
      </div>
      ${cardHtml}
      <p class="login__ver">${APP_VERSION}</p>
    </section>
    <div class="login__art">
      <img src="style/assets/login-illustration.svg" alt="Ilustrasi: anggota tim mengelola dashboard project, kalender, dan to-do" width="520" height="440" />
      <ul class="login__feats">
        <li><span>${ICON.chart}</span>Workload &amp; project per client</li>
        <li><span>${ICON.check}</span>To-do, follow up &amp; assign ke tim</li>
        <li><span>${ICON.bell}</span>Reminder harian &amp; notifikasi</li>
      </ul>
    </div>
  </div>`;

function bindEyes(el) {
  el.querySelectorAll('[data-eye]').forEach((b) => (b.onclick = () => {
    const input = b.parentNode.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.setAttribute('aria-pressed', String(show));
    b.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
  }));
}

const showError = (box, msg) => {
  box.innerHTML = `⚠️ ${esc(msg)}`;
  box.classList.remove('hidden');
};

export default {
  path: '/login',
  title: 'Login',
  autoRefresh: false,
  render(el) {
    if (!auth.needsLogin()) return navigate('/');
    el.innerHTML = shell(`
      <div data-view="login">
        <div class="login__head"><h1>Masuk</h1><p>Selamat datang kembali. Silakan masuk ke akun Anda.</p></div>
        <form class="login__form" data-login autocomplete="on">
          ${emailField()}
          ${passField('password', 'Password', '<button type="button" class="btn-link" data-forgot>Lupa password?</button>')}
          <p class="alert alert--error hidden" data-error role="alert"></p>
          <button class="btn btn--primary btn--block login__submit" type="submit" data-submit>Masuk</button>
          <p class="login__note">Belum punya akun? Hubungi admin untuk dibuatkan.</p>
        </form>
      </div>
      <div data-view="forgot" hidden>
        <div class="login__head"><h1>Lupa password</h1><p>Masukkan email akun Anda. Kami kirim link untuk membuat password baru.</p></div>
        <form class="login__form" data-forgot-form>
          ${emailField('femail')}
          <p class="alert alert--error hidden" data-ferror role="alert"></p>
          <p class="alert alert--info hidden" data-fok role="status"></p>
          <button class="btn btn--primary btn--block login__submit" type="submit" data-fsubmit>Kirim link reset</button>
          <p class="login__note"><button type="button" class="btn-link" data-back>← Kembali ke halaman masuk</button></p>
        </form>
      </div>`);
    bindEyes(el);

    const form = el.querySelector('[data-login]');
    const errorEl = el.querySelector('[data-error]');
    const btn = el.querySelector('[data-submit]');
    // pesan dari link reset yang kedaluwarsa / tidak valid (app.js)
    try {
      const msg = sessionStorage.getItem(LOGIN_MSG_KEY);
      if (msg) {
        sessionStorage.removeItem(LOGIN_MSG_KEY);
        showError(errorEl, msg);
      }
    } catch { /* abaikan */ }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Memuat data…';
      errorEl.classList.add('hidden');
      try {
        await auth.login(form.email.value, form.password.value);
        navigate('/');
      } catch (err) {
        showError(errorEl, errText(err, 'Gagal masuk'));
        btn.disabled = false;
        btn.textContent = 'Masuk';
      }
    });

    // --- lupa password
    const views = { login: el.querySelector('[data-view="login"]'), forgot: el.querySelector('[data-view="forgot"]') };
    const ff = el.querySelector('[data-forgot-form]');
    const show = (v) => {
      views.login.hidden = v !== 'login';
      views.forgot.hidden = v !== 'forgot';
      if (v === 'forgot') {
        ff.femail.value = form.email.value;
        ff.femail.focus();
      } else form.email.focus();
    };
    el.querySelector('[data-forgot]').onclick = () => show('forgot');
    el.querySelector('[data-back]').onclick = () => show('login');
    ff.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = el.querySelector('[data-fsubmit]');
      const ferr = el.querySelector('[data-ferror]');
      const fok = el.querySelector('[data-fok]');
      ferr.classList.add('hidden');
      fok.classList.add('hidden');
      fb.disabled = true;
      fb.textContent = 'Mengirim…';
      try {
        await auth.sendPasswordReset(ff.femail.value);
        fok.innerHTML = `📧 Jika <b>${esc(ff.femail.value.trim())}</b> terdaftar, link reset sudah dikirim. Cek inbox &amp; folder spam, lalu klik link di email (berlaku terbatas).`;
        fok.classList.remove('hidden');
        fb.textContent = 'Kirim ulang';
      } catch (err) {
        showError(ferr, errText(err, 'Gagal mengirim email'));
        fb.textContent = 'Kirim link reset';
      }
      fb.disabled = false;
    });
  },
};

/** Halaman "Buat password baru" — dibuka dari link reset di email (sudah login lewat link). */
export const resetPassword = {
  path: '/reset-password',
  title: 'Buat password baru',
  autoRefresh: false,
  render(el) {
    const email = auth.currentUser()?.email || '';
    el.innerHTML = shell(`
      <div class="login__head"><h1>Buat password baru</h1><p>${email ? `Untuk akun <b>${esc(email)}</b>. ` : ''}Minimal 8 karakter.</p></div>
      <form class="login__form" data-reset>
        ${passField('pw1', 'Password baru', '', 'new-password')}
        ${passField('pw2', 'Ulangi password baru', '', 'new-password')}
        <p class="alert alert--error hidden" data-error role="alert"></p>
        <button class="btn btn--primary btn--block login__submit" type="submit" data-submit>Simpan password</button>
        <p class="login__note"><a href="#/">Lewati, buka aplikasi</a></p>
      </form>`);
    bindEyes(el);
    const f = el.querySelector('[data-reset]');
    const errorEl = el.querySelector('[data-error]');
    const btn = el.querySelector('[data-submit]');
    f.pw1.focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.classList.add('hidden');
      if (f.pw1.value !== f.pw2.value) return showError(errorEl, 'Kedua password tidak sama');
      btn.disabled = true;
      btn.textContent = 'Menyimpan…';
      try {
        await auth.setNewPassword(f.pw1.value);
        toast('🔒 Password baru tersimpan');
        navigate('/');
      } catch (err) {
        showError(errorEl, errText(err, 'Gagal menyimpan password'));
        btn.disabled = false;
        btn.textContent = 'Simpan password';
      }
    });
  },
};
