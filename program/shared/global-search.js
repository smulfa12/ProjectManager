/**
 * Pencarian global (Ctrl+K / ⌘K / tombol 🔍 di sidebar).
 * Satu kotak cari untuk No Jira / Uniq ID / nama project, client, member, activity,
 * Need Attention, dan menu — langsung membuka detailnya.
 */
import * as store from '../../service/store.service.js';
import * as projects from '../../service/project.service.js';
import * as kpi from '../../service/kpi.service.js';
import * as auth from '../../service/auth.service.js';
import * as master from '../../service/master.service.js';
import * as todos from '../../service/todo.service.js';
import { dateLabel } from '../../service/format.service.js';
import { esc, badge } from '../../service/ui.service.js';
import { navigate } from '../../service/router.service.js';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Skor kecocokan: semua kata harus ada. Lebih tinggi bila cocok persis / di awal kode. */
function score(q, keys, text) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return 0;
  const hay = norm(text);
  if (!terms.every((t) => hay.includes(t))) return 0;
  const full = norm(q).trim();
  let s = 1;
  for (const k of keys.map(norm).filter(Boolean)) {
    if (k === full) s = Math.max(s, 100);
    else if (k.startsWith(full)) s = Math.max(s, 50);
    else if (k.includes(full)) s = Math.max(s, 20);
  }
  return s;
}

/** Cari → [{ group, icon, title, sub, href, score }] (maks per grup). */
export function search(q, menu = []) {
  if (!q || !q.trim()) return [];
  const out = [];
  const client = (id) => store.get('clients', id);
  const add = (group, item, keys, text) => {
    const sc = score(q, keys, text);
    if (sc) out.push({ group, ...item, score: sc });
  };

  projects.list().forEach((p) => {
    const c = client(p.clientId);
    const st = master.statusOf(p.status);
    add(
      'Project',
      { icon: '📁', title: `${p.jiraNo || p.code} — ${p.title}`, sub: [c?.code, p.type, p.code !== p.jiraNo ? p.code : '', p.crNo ? `CR ${p.crNo}` : ''].filter(Boolean).join(' · '), tag: badge(st.name, st.tone), href: `/project/detail?id=${p.id}`, closed: st.closed },
      [p.jiraNo, p.code, p.crNo, p.systemId],
      [p.jiraNo, p.code, p.crNo, p.systemId, p.title, p.module, p.type, c?.code, c?.name, p.picBank, p.picMlpt].join(' ')
    );
  });
  store.all('clients').filter((c) => auth.canClient(c.id)).forEach((c) =>
    add('Client', { icon: '🏦', title: `${c.code} — ${c.name}`, sub: c.active === false ? 'Nonaktif' : '', href: `/client/detail?id=${c.id}` }, [c.code, c.name], `${c.code} ${c.name}`)
  );
  store.all('members').filter((m) => m.active !== false).forEach((m) =>
    add('Member', { icon: '👤', title: m.name, sub: [m.team, m.position, m.email].filter(Boolean).join(' · '), href: `/activity?member=${m.id}` }, [m.name, m.email], `${m.name} ${m.email} ${m.team} ${m.position}`)
  );
  const visible = new Set(projects.list().map((p) => p.id));
  store.all('activities').filter((a) => !a.projectId || visible.has(a.projectId)).filter((a) => !String(a.id).startsWith('sdlc-')).forEach((a) => {
    const p = a.projectId ? store.get('projects', a.projectId) : null;
    add('Activity', { icon: '🗓️', title: a.title, sub: [p ? p.jiraNo || p.code : client(a.clientId)?.code, store.get('members', a.memberId)?.name, a.status === 'done' ? 'Selesai' : ''].filter(Boolean).join(' · '), href: a.projectId ? `/project/detail?id=${a.projectId}&tab=timeline` : `/activity?member=${a.memberId || ''}`, closed: a.status === 'done' }, [a.title], `${a.title} ${a.description || ''}`);
  });
  store.all('attention').filter((x) => auth.canClient(x.clientId)).forEach((x) =>
    add('Need Attention', { icon: '⚠️', title: x.title, sub: [client(x.clientId)?.code, x.status].filter(Boolean).join(' · '), href: '/attention', closed: x.status === 'Done' }, [x.title], `${x.title} ${x.detail || ''} ${x.action || ''}`)
  );
  todos.list().forEach((t) =>
    add('To-do', { icon: '☑️', title: t.title, sub: [t.dueDate ? dateLabel(t.dueDate) : '', todos.isDone(t) ? 'Selesai' : 'To-do saya'].filter(Boolean).join(' · '), href: '/', closed: todos.isDone(t) }, [t.title], t.title)
  );
  menu.filter((m) => (!m.admin || auth.isAdmin()) && (!m.kpi || kpi.canUseMenu())).forEach((m) => add('Menu', { icon: m.icon, title: m.label, sub: 'Menu', href: m.path }, [m.label, ...(m.alias || [])], [m.label, ...(m.alias || [])].join(' ')));

  const LIMIT = { Project: 8, Client: 4, Member: 4, Activity: 5, 'Need Attention': 4, 'To-do': 4, Menu: 4 };
  const ORDER = ['Menu', 'Project', 'Client', 'Member', 'Activity', 'To-do', 'Need Attention'];
  // per grup: skor tertinggi dulu, yang masih aktif sebelum yang selesai
  const groups = ORDER.map((g) => out.filter((r) => r.group === g).sort((a, b) => b.score - a.score || Number(a.closed || 0) - Number(b.closed || 0)).slice(0, LIMIT[g]));
  // grup dengan kecocokan persis naik ke atas
  return groups.filter((g) => g.length).sort((a, b) => b[0].score - a[0].score).flat();
}

let openEl = null;
/** Buka kotak cari. */
export function openSearch(menu = []) {
  if (openEl) return openEl.querySelector('input').focus();
  const wrap = document.createElement('div');
  wrap.className = 'gsearch';
  wrap.innerHTML = `
    <div class="gsearch__backdrop" data-close></div>
    <section class="gsearch__panel" role="dialog" aria-modal="true" aria-label="Pencarian">
      <div class="gsearch__bar"><span>🔍</span><input class="gsearch__input" placeholder="Cari No Jira, Uniq ID, project, client, member, activity…" autocomplete="off" spellcheck="false" /><kbd>Esc</kbd></div>
      <div class="gsearch__list" data-list><p class="gsearch__hint">Ketik minimal 2 huruf. ↑↓ pilih · Enter buka · Ctrl+K dari halaman mana saja.</p></div>
    </section>`;
  document.body.appendChild(wrap);
  openEl = wrap;
  const input = wrap.querySelector('input');
  const list = wrap.querySelector('[data-list]');
  let rows = [];
  let sel = 0;
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    wrap.remove();
    openEl = null;
  };
  const go = (i) => {
    const r = rows[i];
    if (!r) return;
    close();
    navigate(r.href);
  };
  const paint = () => {
    list.querySelectorAll('[data-i]').forEach((x) => x.classList.toggle('is-sel', Number(x.dataset.i) === sel));
    list.querySelector('.is-sel')?.scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    const q = input.value;
    rows = q.trim().length >= 2 ? search(q, menu) : [];
    sel = 0;
    if (q.trim().length < 2) {
      list.innerHTML = '<p class="gsearch__hint">Ketik minimal 2 huruf. ↑↓ pilih · Enter buka · Ctrl+K dari halaman mana saja.</p>';
      return;
    }
    if (!rows.length) {
      list.innerHTML = `<p class="gsearch__hint">Tidak ada hasil untuk "<b>${esc(q)}</b>".</p>`;
      return;
    }
    let last = '';
    list.innerHTML = rows
      .map((r, i) => {
        const head = r.group !== last ? `<div class="gsearch__group">${esc(r.group)}</div>` : '';
        last = r.group;
        return `${head}<button type="button" class="gsearch__item ${r.closed ? 'is-closed' : ''}" data-i="${i}"><span class="gsearch__icon">${r.icon}</span><span class="gsearch__text"><b>${esc(r.title)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>${r.tag || ''}</button>`;
      })
      .join('');
    list.querySelectorAll('[data-i]').forEach((b) => {
      b.onclick = () => go(Number(b.dataset.i));
      b.onmousemove = () => {
        if (sel !== Number(b.dataset.i)) ((sel = Number(b.dataset.i)), paint());
      };
    });
    paint();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') return (e.preventDefault(), close());
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length) sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      paint();
    }
    if (e.key === 'Enter' && document.activeElement === input) {
      e.preventDefault();
      go(sel);
    }
  };
  document.addEventListener('keydown', onKey, true);
  wrap.querySelector('[data-close]').onclick = close;
  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(draw, 80);
  });
  input.focus();
}

/** Pasang shortcut Ctrl+K / ⌘K / "/" (di luar kolom isian). */
export function bindSearchShortcut(menu, canUse) {
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) {
      if (!canUse()) return;
      e.preventDefault();
      openSearch(menu);
    }
  });
}
