/**
 * Menu — Kalender Tim
 * Satu kalender bulanan: libur nasional, cuti tim, hold project, target project & jadwal UAT.
 * Klik item untuk membuka detail project / menu Cuti Tim.
 */
import * as todos from '../../service/todo.service.js';
import * as store from '../../service/store.service.js';
import * as projects from '../../service/project.service.js';
import * as activities from '../../service/activity.service.js';
import * as sdlc from '../../service/sdlc.service.js';
import * as leaves from '../../service/leave.service.js';
import * as holdSvc from '../../service/hold.service.js';
import * as master from '../../service/master.service.js';
import * as auth from '../../service/auth.service.js';
import { esc, pageHeader, options, openModal } from '../../service/ui.service.js';
import { today, addDays, diffDays as diff, parseDate, toISODate, dateLabel, holidayName, isWorkday } from '../../service/format.service.js';
import { navigate } from '../../service/router.service.js';

const KEY = 'pm.calendar';
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
export const KINDS = [
  { key: 'holiday', label: 'Libur nasional', icon: '📅' },
  { key: 'leave', label: 'Cuti tim', icon: '🌴' },
  { key: 'uat', label: 'UAT', icon: '🧪' },
  { key: 'target', label: 'Target project', icon: '🎯' },
  { key: 'hold', label: 'Project hold', icon: '⏸' },
];
const UAT_RE = /\buat\b/i;

const code = (p) => p?.jiraNo || p?.code || '';
const clientCode = (id) => store.get('clients', id)?.code || '';
/** "BNU BV-123" — kode client tidak diulang bila No Jira / ID sudah diawali kode client. */
const pLabel = (p) => {
  const c = clientCode(p.clientId);
  const k = code(p);
  return c && !k.toUpperCase().startsWith(c.toUpperCase()) ? `${c} ${k}` : k;
};

/** Semua item kalender di rentang [from, to] → [{ kind, from, to, label, title, href }]. */
export function events(from, to, f = {}) {
  const out = [];
  const visible = projects.list().filter((p) => !f.clientId || p.clientId === f.clientId);
  const pById = new Map(visible.map((p) => [p.id, p]));
  const hit = (a, b) => a && (b || a) >= from && a <= to;

  master.holidays().forEach((h) => hit(h.date) && out.push({ kind: 'holiday', from: h.date, to: h.date, label: h.name, title: `Libur: ${h.name}` }));

  leaves.inRange(from, to, f.memberId).forEach((l) => {
    const m = store.get('members', l.memberId);
    if (!m) return;
    if (f.clientId && !(m.clientIds || []).includes(f.clientId) && !auth.isAdmin()) return;
    const t = leaves.typeOf(l.type);
    const backup = l.backupId ? ` · backup ${store.get('members', l.backupId)?.name || ''}` : '';
    out.push({ kind: 'leave', from: l.fromDate, to: l.toDate, label: `${t.icon} ${m.name}`, title: `${m.name} — ${t.key}${l.halfDay ? ' (½ hari)' : ''} ${dateLabel(l.fromDate)} – ${dateLabel(l.toDate)}${backup}${l.note ? `\n${l.note}` : ''}`, href: '/leave', workdaysOnly: true });
  });

  activities.list().forEach((a) => {
    const p = pById.get(a.projectId);
    if (!p || !a.planStart || !a.planEnd || a.status === 'done') return;
    const name = sdlc.stepName(a) || a.title;
    if (!UAT_RE.test(name) || !hit(a.planStart, a.planEnd)) return;
    if (f.memberId && a.memberId !== f.memberId) return;
    out.push({ kind: 'uat', from: a.planStart, to: a.planEnd, label: `🧪 ${pLabel(p)}`, title: `UAT ${clientCode(p.clientId)} ${code(p)} — ${p.title}\n${dateLabel(a.planStart)} – ${dateLabel(a.planEnd)}`, href: `/project/detail?id=${p.id}&tab=timeline`, workdaysOnly: true });
  });

  visible.forEach((p) => {
    if (p.target && !master.isClosed(p.status) && hit(p.target) && (!f.memberId || (p.members || []).some((m) => (m.memberId || m.id || m) === f.memberId))) {
      out.push({ kind: 'target', from: p.target, to: p.target, label: `🎯 ${pLabel(p)}`, title: `Target ${clientCode(p.clientId)} ${code(p)} — ${p.title} (${p.status})`, href: `/project/detail?id=${p.id}` });
    }
    holdSvc.holds(p).forEach((h) => {
      const end = h.to ? addDays(h.to, -1) : to;
      if (!hit(h.from, end)) return;
      out.push({ kind: 'hold', from: h.from, to: end, label: `⏸ ${pLabel(p)}`, title: `Hold ${clientCode(p.clientId)} ${code(p)} — ${p.title}\nsejak ${dateLabel(h.from)}${h.to ? ` s/d ${dateLabel(addDays(h.to, -1))}` : ' (masih hold)'}${h.reason ? `\n${h.reason}` : ''}`, href: `/project/detail?id=${p.id}`, workdaysOnly: true });
    });
  });
  return out;
}

const DAY_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const VIEWS = [
  ['month', 'Bulanan'],
  ['week', 'Mingguan'],
  ['day', 'Harian'],
];
const ORDER = Object.fromEntries(KINDS.map((k, i) => [k.key, i]));
const fullDate = (d) => `${DAY_FULL[parseDate(d).getDay()]}, ${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const weekStart = (d) => addDays(d, -((parseDate(d).getDay() + 6) % 7));
const shift = (d, view, n) => {
  if (view === 'day') return addDays(d, n);
  if (view === 'week') return addDays(d, n * 7);
  const dt = parseDate(d);
  return toISODate(new Date(dt.getFullYear(), dt.getMonth() + n, 1));
};

/** Item kalender pada satu tanggal (urut jenis lalu nama). */
const itemsOn = (evs, d) => evs.filter((e) => e.from <= d && e.to >= d && (!e.workdaysOnly || isWorkday(d))).sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.label.localeCompare(b.label));

/** Tambahan ala reminder untuk satu tanggal: activity target selesai & Need Attention jatuh tempo. */
function extrasOn(d, f) {
  const visible = new Set(projects.list().filter((p) => !f.clientId || p.clientId === f.clientId).map((p) => p.id));
  const due = activities
    .list()
    .filter((a) => a.planEnd === d && a.status !== 'done' && (!f.memberId || a.memberId === f.memberId))
    .filter((a) => (a.projectId ? visible.has(a.projectId) : !f.clientId || a.clientId === f.clientId))
    .sort((a, b) => (a.memberId || '').localeCompare(b.memberId || ''));
  const att = store
    .all('attention')
    .filter((x) => x.dueDate === d && x.status !== 'Done' && auth.canClient(x.clientId) && (!f.clientId || x.clientId === f.clientId));
  // to-do pribadi user login (hanya bila tidak memfilter member lain)
  const me = auth.realMember();
  const todo = !f.memberId || f.memberId === me?.id ? todos.dueOn(d).concat(d === today() ? todos.overdue() : []) : [];
  return { due, att, todo };
}

/** Isi daftar satu tanggal (popup & tampilan harian). */
function dayDetail(d, evs, f) {
  const items = itemsOn(evs, d);
  const { due, att, todo } = extrasOn(d, f);
  const hol = holidayName(d);
  const t = today();
  const when = d === t ? 'Hari ini' : d < t ? `${Math.round((parseDate(t) - parseDate(d)) / 86400000)} hari lalu` : `${Math.round((parseDate(d) - parseDate(t)) / 86400000)} hari lagi`;
  const evRow = (e) => {
    const [head, ...rest] = String(e.title).split('\n');
    return `<li class="cal-list__item cal-list__item--${e.kind}">
      <div><b>${esc(head)}</b>${rest.length ? `<small>${rest.map(esc).join('<br />')}</small>` : ''}</div>
      ${e.href ? `<button type="button" class="btn btn--ghost btn--sm" data-go="${esc(e.href)}">Buka</button>` : ''}</li>`;
  };
  const sections = KINDS.map((k) => {
    const list = items.filter((e) => e.kind === k.key);
    return list.length ? `<h4 class="cal-list__head">${k.icon} ${k.label} <span class="muted">${list.length}</span></h4><ul class="cal-list">${list.map(evRow).join('')}</ul>` : '';
  }).join('');
  const dueHtml = due.length
    ? `<h4 class="cal-list__head">🗓️ Activity target selesai <span class="muted">${due.length}</span></h4><ul class="cal-list">${due
        .map((a) => {
          const p = a.projectId ? store.get('projects', a.projectId) : null;
          const late = d < t;
          return `<li class="cal-list__item cal-list__item--due ${late ? 'is-late' : ''}"><div><b>${esc(a.title)}</b><small>${esc(store.get('members', a.memberId)?.name || 'Belum di-assign')} · ${esc(p ? `${p.jiraNo || p.code} — ${p.title}` : activities.scopeLabel(a))} · progress ${a.progress || 0}%${late ? ' · <span class="text-red">terlambat</span>' : ''}</small></div>
            <button type="button" class="btn btn--ghost btn--sm" data-go="${esc(p ? `/project/detail?id=${p.id}&tab=timeline` : `/activity?member=${a.memberId || ''}`)}">Buka</button></li>`;
        })
        .join('')}</ul>`
    : '';
  const attHtml = att.length
    ? `<h4 class="cal-list__head">⚠️ Need Attention jatuh tempo <span class="muted">${att.length}</span></h4><ul class="cal-list">${att
        .map((x) => `<li class="cal-list__item cal-list__item--att"><div><b>${esc(x.title)}</b><small>${esc(store.get('clients', x.clientId)?.code || '')} · ${esc(x.status)}${x.pic ? ` · PIC ${esc(x.pic)}` : ''}</small></div><button type="button" class="btn btn--ghost btn--sm" data-go="/attention">Buka</button></li>`)
        .join('')}</ul>`
    : '';
  const todoHtml = todo.length
    ? `<h4 class="cal-list__head">☑️ To-do saya <span class="muted">${todo.length}</span></h4><ul class="cal-list">${todo
        .map((x) => {
          const p = x.projectId ? store.get('projects', x.projectId) : null;
          return `<li class="cal-list__item cal-list__item--todo ${x.dueDate < t ? 'is-late' : ''}"><div><b>${esc(x.title)}</b><small>${p ? esc(p.jiraNo || p.code) + ' · ' : ''}${x.dueDate < t ? '<span class="text-red">terlambat</span>' : 'pribadi'}</small></div><button type="button" class="btn btn--ghost btn--sm" data-go="/">Buka</button></li>`;
        })
        .join('')}</ul>`
    : '';
  const empty = !items.length && !due.length && !att.length && !todo.length;
  return `
    <p class="cal-detail__meta">${esc(when)}${!isWorkday(d) ? ` · <b class="text-red">${hol ? `Libur: ${esc(hol)}` : 'Akhir pekan'}</b>` : ''}</p>
    ${empty ? '<p class="muted">Tidak ada jadwal di tanggal ini.</p>' : sections + todoHtml + dueHtml + attHtml}`;
}

function openDay(d, evs, f) {
  const modal = openModal({ title: `📆 ${fullDate(d)}`, body: `<div class="cal-detail">${dayDetail(d, evs, f)}</div>` });
  modal.el.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => (modal.close(), navigate(b.dataset.go))));
}

const evButton = (e) => `<button type="button" class="cal__ev cal__ev--${e.kind}" title="${esc(e.title)}" ${e.href ? `data-href="${esc(e.href)}"` : ''}>${esc(e.label)}</button>`;

export default {
  path: '/calendar',
  watch: ['leaves', 'projects', 'activities', 'members', 'clients', 'attention', 'todos', 'settings'],
  title: 'Kalender Tim',
  render(el, params) {
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    } catch { /* abaikan */ }
    const f = {
      view: params.view || saved.view || 'month',
      date: params.date || (params.month ? `${params.month}-01` : '') || saved.date || today(),
      clientId: saved.clientId || '',
      memberId: saved.memberId || '',
      kinds: new Set(saved.kinds || KINDS.map((k) => k.key)),
    };
    if (!VIEWS.some(([k]) => k === f.view)) f.view = 'month';
    const memberList = store.all('members').filter((m) => m.active !== false).sort((a, b) => a.name.localeCompare(b.name));
    const clientList = store.all('clients').filter((c) => auth.canClient(c.id)).sort((a, b) => (a.code || '').localeCompare(b.code || ''));

    el.innerHTML = `
      ${pageHeader({ title: 'Kalender Tim', subtitle: 'Libur nasional, cuti, UAT, target & hold project — klik tanggal untuk melihat daftarnya', icon: '📆' })}
      <section class="card">
        <div class="toolbar cal-toolbar">
          <div class="row gap-sm">
            <button class="btn btn--ghost btn--sm" data-nav="-1" aria-label="Sebelumnya">‹</button>
            <strong class="cal-title" data-title></strong>
            <button class="btn btn--ghost btn--sm" data-nav="1" aria-label="Berikutnya">›</button>
            <button class="btn btn--ghost btn--sm" data-nav="0">Hari ini</button>
          </div>
          <div class="seg" data-views>${VIEWS.map(([k, l]) => `<button type="button" class="seg__btn ${f.view === k ? 'is-on' : ''}" data-view="${k}">${l}</button>`).join('')}</div>
          <select class="input input--sm" data-f="clientId"><option value="">Semua client</option>${options(clientList.map((c) => ({ k: c.id, l: `${c.code} — ${c.name}` })), f.clientId, { valueKey: 'k', labelKey: 'l' })}</select>
          <select class="input input--sm" data-f="memberId"><option value="">Semua member</option>${options(memberList.map((m) => ({ k: m.id, l: m.name })), f.memberId, { valueKey: 'k', labelKey: 'l' })}</select>
        </div>
        <div class="chips cal-kinds">${KINDS.map((k) => `<label class="chip cal-chip cal-chip--${k.key}"><input type="checkbox" data-kind="${k.key}" ${f.kinds.has(k.key) ? 'checked' : ''} /> ${k.icon} ${k.label}</label>`).join('')}</div>
        <div data-cal></div>
      </section>`;

    const persist = () => sessionStorage.setItem(KEY, JSON.stringify({ view: f.view, date: f.date, clientId: f.clientId, memberId: f.memberId, kinds: [...f.kinds] }));
    const box = el.querySelector('[data-cal]');
    const t = today();

    /** Sel tanggal (bulanan & mingguan). max = batas item tampil (0 = semua). */
    const cell = (d, evs, { max = 4, out = false, dow = '' } = {}) => {
      const hol = holidayName(d);
      const items = itemsOn(evs, d);
      const shown = max ? items.slice(0, max) : items;
      const { due } = extrasOn(d, f);
      return `<div class="cal__day ${out ? 'is-out' : ''} ${!isWorkday(d) ? 'is-off' : ''} ${d === t ? 'is-today' : ''}" data-day="${d}" role="button" tabindex="0" aria-label="${esc(fullDate(d))}">
        <div class="cal__num"><span>${dow ? `<span class="cal__dowin">${dow} </span>` : ''}${Number(d.slice(8))}</span>${hol ? `<span class="cal__hol" title="${esc(hol)}">libur</span>` : ''}${due.length ? `<span class="cal__due" title="${due.length} activity target selesai">🗓️${due.length}</span>` : ''}</div>
        ${shown.map(evButton).join('')}
        ${items.length > shown.length ? `<span class="cal__more">+${items.length - shown.length} lainnya</span>` : ''}
      </div>`;
    };

    const draw = () => {
      persist();
      const title = el.querySelector('[data-title]');
      let html = '';
      let evs = [];
      const sum = (from, to, label) => {
        const inRange = evs.filter((e) => e.to >= from && e.from <= to);
        return `<p class="muted small cal-sum">${label}: ${KINDS.filter((k) => f.kinds.has(k.key)).map((k) => `${k.icon} ${inRange.filter((e) => e.kind === k.key).length} ${k.label.toLowerCase()}`).join(' · ')}${master.holidays().length ? '' : ' · <b>Daftar libur nasional belum diisi</b> (Pengaturan → Master Data)'}</p>`;
      };
      if (f.view === 'month') {
        const ym = f.date.slice(0, 7);
        const [y, m] = ym.split('-').map(Number);
        title.textContent = `${MONTHS[m - 1]} ${y}`;
        const first = `${ym}-01`;
        const last = toISODate(new Date(y, m, 0));
        const gridFrom = weekStart(first);
        const weeks = Math.ceil((diff(gridFrom, last) + 1) / 7);
        const gridTo = addDays(gridFrom, weeks * 7 - 1);
        evs = events(gridFrom, gridTo, f).filter((e) => f.kinds.has(e.kind));
        html = `<div class="cal">${DAYS.map((d, i) => `<div class="cal__dow ${i > 4 ? 'is-weekend' : ''}">${d}</div>`).join('')}`;
        for (let i = 0; i < weeks * 7; i++) {
          const d = addDays(gridFrom, i);
          html += cell(d, evs, { out: d.slice(0, 7) !== ym });
        }
        html += '</div>' + sum(first, last, 'Bulan ini');
      } else if (f.view === 'week') {
        const from = weekStart(f.date);
        const to = addDays(from, 6);
        title.textContent = `${dateLabel(from)} – ${dateLabel(to)}`;
        evs = events(from, to, f).filter((e) => f.kinds.has(e.kind));
        html = `<div class="cal cal--week">${Array.from({ length: 7 }, (_, i) => {
          const d = addDays(from, i);
          return `<div class="cal__dow ${i > 4 ? 'is-weekend' : ''}">${DAYS[i]} ${Number(d.slice(8))}</div>`;
        }).join('')}${Array.from({ length: 7 }, (_, i) => cell(addDays(from, i), evs, { max: 0, dow: DAY_FULL[(i + 1) % 7] })).join('')}</div>` + sum(from, to, 'Minggu ini');
      } else {
        title.textContent = fullDate(f.date);
        evs = events(f.date, f.date, f).filter((e) => f.kinds.has(e.kind));
        html = `<div class="cal-detail cal-detail--page">${dayDetail(f.date, evs, f)}</div>`;
      }
      box.innerHTML = html;
      box.querySelectorAll('[data-href]').forEach(
        (b) =>
          (b.onclick = (e) => {
            e.stopPropagation();
            // HP: item terlalu kecil untuk diklik tepat → buka daftar tanggalnya saja
            if (window.innerWidth <= 720) return openDay(b.closest('[data-day]').dataset.day, evs, f);
            navigate(b.dataset.href);
          })
      );
      box.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => navigate(b.dataset.go)));
      box.querySelectorAll('[data-day]').forEach((c) => {
        c.onclick = () => openDay(c.dataset.day, evs, f);
        c.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openDay(c.dataset.day, evs, f));
      });
    };

    el.querySelectorAll('[data-nav]').forEach((b) => (b.onclick = () => ((f.date = b.dataset.nav === '0' ? today() : shift(f.date, f.view, Number(b.dataset.nav))), draw())));
    el.querySelectorAll('[data-view]').forEach(
      (b) =>
        (b.onclick = () => {
          const from = f.view;
          f.view = b.dataset.view;
          // dari Bulanan (tanggal = tgl 1) ke Mingguan/Harian: bulan ini → hari ini; bulan lain → tgl 1 bulan itu.
          // dari Mingguan/Harian: tetap di tanggal yang sedang dilihat
          if (from === 'month' && f.view !== 'month' && f.date.slice(0, 7) === today().slice(0, 7)) f.date = today();
          el.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('is-on', x === b));
          draw();
        })
    );
    el.querySelectorAll('[data-f]').forEach((s) => s.addEventListener('change', () => ((f[s.dataset.f] = s.value), draw())));
    el.querySelectorAll('[data-kind]').forEach((c) => c.addEventListener('change', () => (c.checked ? f.kinds.add(c.dataset.kind) : f.kinds.delete(c.dataset.kind), draw())));
    draw();
  },
};
