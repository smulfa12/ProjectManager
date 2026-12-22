/**
 * Hub — satu menu yang menampung beberapa halaman sebagai tab (atau tombol pil).
 * Halaman di dalamnya tetap modul biasa ({render, watch}); judulnya disembunyikan lewat CSS
 * (.hub__body > .page-head) sehingga yang tampil hanya tombol aksinya.
 *
 * items: [{ key, label, mod, params?: (params) => params, admin? }]
 * style: 'tabs' (bawah judul) | 'seg' (pil di kanan judul — untuk mode tampilan data yang sama)
 */
import { esc, pageHeader, tabs, bindTabs } from '../../service/ui.service.js';
import * as auth from '../../service/auth.service.js';

export function seg(list, active, attr = 'data-tab') {
  return `<div class="seg" role="tablist">${list
    .map(([k, label]) => `<button type="button" class="seg__btn ${k === active ? 'tab--on' : ''}" ${attr}="${esc(k)}" role="tab">${label}</button>`)
    .join('')}</div>`;
}

export function hub({ path, title, icon, subtitle = '', items, param = 'tab', style = 'tabs' }) {
  let active = null;
  const visible = () => items.filter((i) => !i.admin || auth.isAdmin());
  return {
    path,
    title,
    get watch() { return active?.mod.watch; },
    get autoRefresh() { return active?.mod.autoRefresh; },
    render(el, params = {}) {
      const list = visible();
      active = list.find((i) => i.key === params[param]) || list[0];
      const nav = list.map((i) => [i.key, i.label]);
      el.innerHTML = `
        ${pageHeader({ title, subtitle, icon, actions: style === 'seg' ? seg(nav, active.key) : '' })}
        ${style === 'tabs' ? tabs(nav, active.key) : ''}
        <div class="hub__body" data-hub-body></div>`;
      bindTabs(el.querySelector('.page-head').parentNode, (k) => {
        if (k !== active.key) location.hash = `#${path}?${param}=${encodeURIComponent(k)}`;
      });
      const sub = active.params ? active.params(params) : params;
      return active.mod.render(el.querySelector('[data-hub-body]'), sub);
    },
  };
}

/** Rute lama → tujuan baru (query lama ikut dibawa). */
export function redirect(path, to, map = (p) => p) {
  return {
    path,
    title: '',
    render(el, params = {}) {
      const [base, q = ''] = to.split('?');
      const qs = new URLSearchParams({ ...map(params), ...Object.fromEntries(new URLSearchParams(q)) });
      location.replace(`#${base}${qs.toString() ? '?' + qs : ''}`);
    },
  };
}
