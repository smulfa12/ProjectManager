/**
 * Router Service
 * Hash router kecil: "#/inventory/input?id=xxx".
 * Setiap modul program mendaftarkan { path, render } dan router
 * yang memanggil render() saat URL berubah.
 *
 * Opsi modul:
 *  - autoRefresh: false → halaman tidak di-render ulang otomatis saat
 *    ada data baru dari user lain (dipakai halaman form supaya isian tidak hilang).
 *  - watch: ['projects', 'activities', …] → hanya di-render ulang bila tabel tsb berubah
 *    ('settings' = pengaturan). Tanpa watch: semua tabel kecuali yang di IGNORE.
 *
 * Render ulang latar belakang digabung (beberapa perubahan beruntun → sekali gambar),
 * ditunda selama user sedang mengetik / membuka modal, dan selama tab tidak terlihat.
 */
const IGNORE = new Set(['reminderLogs']);
const BATCH_MS = 400;
export function createRouter({ outlet, notFound = '/', onNavigate = () => {}, guard = () => null }) {
  const routes = new Map();
  let cleanup = null;
  let current = null;
  let timer = null;
  let pendingKeys = new Set();
  let pendingAll = false;
  let isBusyFn = () => false;

  function parse() {
    const hash = location.hash.replace(/^#/, '') || '/';
    const [path, query = ''] = hash.split('?');
    return { path, params: Object.fromEntries(new URLSearchParams(query)) };
  }

  async function resolve({ keepScroll = false } = {}) {
    if (!keepScroll) {
      // pindah halaman: perubahan yang tertunda sudah ikut tergambar
      pendingKeys = new Set();
      pendingAll = false;
    }
    const { path, params } = parse();
    const redirect = guard(path);
    if (redirect && redirect !== path) {
      location.hash = '#' + redirect;
      return;
    }
    const mod = routes.get(path) || routes.get(notFound);
    const scrollY = window.scrollY;
    if (typeof cleanup === 'function') {
      try { await cleanup(); } catch { /* abaikan */ }
    }
    cleanup = null;
    current = mod;
    outlet.innerHTML = '';
    const view = document.createElement('div');
    view.className = 'view' + (keepScroll ? ' view--still' : '');
    outlet.appendChild(view);
    if (mod.title) document.title = `${mod.title} · Project Manager`;
    try {
      onNavigate(path, mod);
      cleanup = await mod.render(view, params);
    } catch (err) {
      console.error(err);
      if (window.pmShowError) {
        outlet.innerHTML = '';
        window.pmShowError(err?.message || String(err));
      } else {
        view.innerHTML = `<div class="app-error"><b>⚠️ Halaman gagal ditampilkan</b><p>${String(err?.message || err).replace(/</g, '&lt;')}</p></div>`;
      }
    }
    window.scrollTo(0, keepScroll ? scrollY : 0);
  }

  let backgroundRenders = 0;
  const relevant = () => {
    if (!current || current.autoRefresh === false) return false;
    if (pendingAll) return true;
    const watch = current.watch ? new Set(current.watch) : null;
    return [...pendingKeys].some((k) => (watch ? watch.has(k) : !IGNORE.has(k)));
  };
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  }
  function flush() {
    timer = null;
    if (!pendingAll && !pendingKeys.size) return;
    if (!relevant()) {
      pendingKeys = new Set();
      return;
    }
    // tab tidak terlihat / user sedang mengetik atau membuka modal → tunda, jangan dibuang
    if (document.visibilityState === 'hidden' || isBusyFn()) return schedule(1500);
    pendingKeys = new Set();
    pendingAll = false;
    backgroundRenders++;
    resolve({ keepScroll: true });
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && (pendingAll || pendingKeys.size) && schedule(200));

  return {
    register(mod) {
      routes.set(mod.path, mod);
      return this;
    },
    start() {
      window.addEventListener('hashchange', () => resolve());
      resolve();
    },
    refresh: () => resolve(),
    /**
     * Render ulang halaman aktif di latar belakang (data baru dari server).
     * change = { key } tabel yang berubah, atau { all: true } setelah muat ulang semua data.
     */
    refreshInBackground(isBusy = () => false, change = { all: true }) {
      isBusyFn = isBusy;
      if (change?.all || !change?.key) pendingAll = true;
      else pendingKeys.add(change.key);
      schedule(BATCH_MS);
    },
    /** Untuk tes / debug: jumlah render latar belakang sejak halaman dibuka. */
    stats: () => ({ backgroundRenders }),
  };
}

export const navigate = (path) => (location.hash = '#' + path);
