/**
 * Combo Service — dropdown yang bisa dicari (searchable select) untuk seluruh aplikasi.
 *
 * Dipasang otomatis (lihat autoCombo) pada <select> yang pilihannya banyak (> MIN_OPTIONS),
 * misalnya pilihan project / No Jira, client, member. Bisa dipaksa dengan atribut
 * data-search, atau dimatikan dengan data-nosearch.
 *
 * <select> asli tetap ada (disembunyikan) sebagai sumber nilai: form, FormData, required,
 * event "change", dan kode lama yang mengisi ulang pilihan (innerHTML) / mengubah .value tetap jalan.
 */
const MIN_OPTIONS = 12;
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

let openState = null; // { combo, list, items, active }

function closeList() {
  if (!openState) return;
  openState.list.remove();
  openState.combo.classList.remove('is-open');
  openState.combo.querySelector('.combo__input').setAttribute('aria-expanded', 'false');
  openState = null;
}

/** Tampilkan teks pilihan terpilih di kotak combo. */
function refresh(select) {
  const combo = select._combo;
  if (!combo) return;
  const opt = select.options[select.selectedIndex];
  const input = combo.querySelector('.combo__input');
  if (document.activeElement !== input || !openState) input.value = opt && opt.value !== '' ? opt.textContent : '';
  input.placeholder = opt && opt.value === '' ? opt.textContent : select.options[0]?.value === '' ? select.options[0].textContent : 'Pilih…';
  input.disabled = select.disabled;
  combo.classList.toggle('is-disabled', select.disabled);
}

function position(combo, list) {
  const r = combo.getBoundingClientRect();
  const below = window.innerHeight - r.bottom;
  const h = Math.min(320, list.scrollHeight || 320);
  list.style.minWidth = `${r.width}px`;
  list.style.maxWidth = `${Math.max(r.width, Math.min(640, window.innerWidth - r.left - 12))}px`;
  list.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - list.offsetWidth - 8))}px`;
  list.style.top = below < h + 12 && r.top > below ? `${Math.max(8, r.top - h - 4)}px` : `${r.bottom + 4}px`;
}

function renderList(select, query) {
  const st = openState;
  const words = norm(query).split(/\s+/).filter(Boolean);
  st.items = [];
  const html = [];
  let lastGroup = null;
  [...select.options].forEach((o, i) => {
    if (o.disabled && o.value === '') return;
    const text = o.textContent;
    if (words.length && !words.every((w) => norm(text).includes(w))) return;
    const g = o.parentElement?.tagName === 'OPTGROUP' ? o.parentElement.label : null;
    if (g && g !== lastGroup) html.push(`<div class="combo__group">${escHtml(g)}</div>`);
    lastGroup = g;
    st.items.push(i);
    html.push(`<div class="combo__opt ${i === select.selectedIndex ? 'is-selected' : ''} ${o.value === '' ? 'is-empty' : ''}" data-i="${i}" role="option">${highlight(text, words)}</div>`);
  });
  st.list.innerHTML = html.join('') || '<div class="combo__none">Tidak ditemukan</div>';
  st.active = Math.max(0, st.items.indexOf(select.selectedIndex));
  if (words.length) st.active = Math.max(0, st.items.findIndex((i) => select.options[i].value !== ''));
  mark();
  position(st.combo, st.list);
}

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function highlight(text, words) {
  let out = escHtml(text);
  words.forEach((w) => {
    const re = new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
    out = out.replace(re, '<mark>$1</mark>');
  });
  return out;
}

function mark() {
  const st = openState;
  st.list.querySelectorAll('.combo__opt').forEach((el, k) => el.classList.toggle('is-active', k === st.active));
  st.list.querySelectorAll('.combo__opt')[st.active]?.scrollIntoView({ block: 'nearest' });
}

function choose(select, index) {
  if (index == null || index < 0) return;
  const changed = select.selectedIndex !== index;
  select.selectedIndex = index;
  closeList();
  refresh(select);
  if (changed) {
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function openList(select) {
  if (select.disabled) return;
  if (openState?.combo === select._combo) return;
  closeList();
  const list = document.createElement('div');
  list.className = 'combo__list';
  list.setAttribute('role', 'listbox');
  document.body.appendChild(list);
  openState = { combo: select._combo, list, items: [], active: 0, select };
  select._combo.classList.add('is-open');
  select._combo.querySelector('.combo__input').setAttribute('aria-expanded', 'true');
  list.addEventListener('mousedown', (e) => e.preventDefault()); // fokus tetap di input
  list.addEventListener('click', (e) => {
    const el = e.target.closest('.combo__opt');
    if (el) choose(select, Number(el.dataset.i));
  });
  renderList(select, '');
}

/** Ubah satu <select> menjadi combo yang bisa dicari. */
export function enhance(select) {
  if (select._combo || select.multiple || select.dataset.nosearch !== undefined) return;
  const combo = document.createElement('div');
  combo.className = `combo ${select.classList.contains('input--sm') ? 'combo--sm' : ''}`;
  const input = document.createElement('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.className = `${select.className} combo__input`;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');
  if (select.title) input.title = select.title;
  select.parentNode.insertBefore(combo, select);
  combo.appendChild(input);
  combo.appendChild(select);
  select.classList.add('combo__native');
  select.tabIndex = -1;
  select._combo = combo;

  // nilai diubah lewat kode (select.value = …) → tampilan ikut
  const proto = HTMLSelectElement.prototype;
  ['value', 'selectedIndex'].forEach((prop) => {
    const d = Object.getOwnPropertyDescriptor(proto, prop);
    Object.defineProperty(select, prop, {
      configurable: true,
      get() { return d.get.call(this); },
      set(v) { d.set.call(this, v); refresh(this); },
    });
  });
  // pilihan diisi ulang / disabled berubah → tampilan ikut
  new MutationObserver(() => {
    refresh(select);
    if (openState?.select === select) renderList(select, input.value === select.options[select.selectedIndex]?.textContent ? '' : input.value);
  }).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  select.addEventListener('change', () => refresh(select));
  // browser menandai select required yang kosong → arahkan fokus ke combo
  select.addEventListener('invalid', () => input.focus());

  input.addEventListener('focus', () => {
    openList(select);
    input.select();
  });
  input.addEventListener('click', () => openList(select));
  input.addEventListener('input', () => {
    openList(select);
    renderList(select, input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (!openState && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
      if (e.key !== 'Enter') {
        e.preventDefault();
        openList(select);
      }
      return;
    }
    const st = openState;
    if (!st) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      st.active = Math.min(st.items.length - 1, st.active + 1);
      mark();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      st.active = Math.max(0, st.active - 1);
      mark();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(select, st.items[st.active]);
    } else if (e.key === 'Escape') {
      e.stopPropagation(); // jangan tutup modal
      closeList();
      refresh(select);
    } else if (e.key === 'Tab') {
      closeList();
      refresh(select);
    }
  });
  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (openState?.select === select && document.activeElement !== input) closeList();
      refresh(select);
    }, 120);
  });
  refresh(select);
}

/** Pasang combo pada select yang memenuhi syarat di dalam root (dan yang muncul kemudian). */
export function autoCombo(root = document.body) {
  const scan = (el) =>
    el.querySelectorAll?.('select:not([multiple]):not([data-nosearch])').forEach((s) => {
      if (s._combo) return;
      if (s.dataset.search !== undefined || s.options.length > MIN_OPTIONS) enhance(s);
    });
  scan(root);
  new MutationObserver((muts) =>
    muts.forEach((m) =>
      m.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        if (n.tagName === 'SELECT') scan(n.parentNode);
        else scan(n);
        // select yang pilihannya baru diisi belakangan (mis. client → project)
        if (n.tagName === 'OPTION' && n.parentNode?.tagName === 'SELECT') scan(n.parentNode.parentNode);
      })
    )
  ).observe(root, { childList: true, subtree: true });
  document.addEventListener('mousedown', (e) => {
    if (openState && !openState.combo.contains(e.target) && !openState.list.contains(e.target)) {
      const s = openState.select;
      closeList();
      refresh(s);
    }
  });
  const repos = () => openState && position(openState.combo, openState.list);
  window.addEventListener('resize', repos);
  document.addEventListener('scroll', repos, true);
}
