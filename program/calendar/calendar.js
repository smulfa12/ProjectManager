/**
 * Menu — Kalender Tim
 * Satu kalender bulanan: libur nasional, cuti tim, hold project, target project & jadwal UAT.
 * Klik item untuk membuka detail project / menu Cuti Tim.
 */
import * as store from '../../service/store.service.js';
import * as projects from '../../service/project.service.js';
import * as activities from '../../service/activity.service.js';
import * as sdlc from '../../service/sdlc.service.js';
import * as leaves from '../../service/leave.service.js';
import * as holdSvc from '../../service/hold.service.js';
import * as master from '../../service/master.service.js';
import * as auth from '../../service/auth.service.js';
import { esc, pageHeader, options } from '../../service/ui.service.js';
import { today, addDays, parseDate, toISODate, dateLabel, holidayName, isWorkday } from '../../service/format.service.js';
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

const monthStart = (ym) => `${ym}-01`;
const shiftMonth = (ym, n) => {
  const d = parseDate(monthStart(ym));
  d.setMonth(d.getMonth() + n);
  return toISODate(d).slice(0, 7);
};

export default {
  path: '/calendar',
  watch: ['leaves', 'projects', 'activities', 'members', 'clients', 'settings'],
  title: 'Kalender Tim',
  render(el, params) {
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    } catch { /* abaikan */ }
    const f = {
      ym: params.month || saved.ym || today().slice(0, 7),
      clientId: saved.clientId || '',
      memberId: saved.memberId || '',
      kinds: new Set(saved.kinds || KINDS.map((k) => k.key)),
    };
    const memberList = store.all('members').filter((m) => m.active !== false).sort((a, b) => a.name.localeCompare(b.name));
    const clientList = store.all('clients').filter((c) => auth.canClient(c.id)).sort((a, b) => (a.code || '').localeCompare(b.code || ''));

    el.innerHTML = `
      ${pageHeader({ title: 'Kalender Tim', subtitle: 'Libur nasional, cuti, UAT, target & hold project dalam satu bulan', icon: '📆' })}
      <section class="card">
        <div class="toolbar cal-toolbar">
          <div class="row gap-sm">
            <button class="btn btn--ghost btn--sm" data-nav-m="-1">‹</button>
            <strong class="cal-title" data-title></strong>
            <button class="btn btn--ghost btn--sm" data-nav-m="1">›</button>
            <button class="btn btn--ghost btn--sm" data-nav-m="0">Bulan ini</button>
          </div>
          <select class="input input--sm" data-f="clientId"><option value="">Semua client</option>${options(clientList.map((c) => ({ k: c.id, l: `${c.code} — ${c.name}` })), f.clientId, { valueKey: 'k', labelKey: 'l' })}</select>
          <select class="input input--sm" data-f="memberId"><option value="">Semua member</option>${options(memberList.map((m) => ({ k: m.id, l: m.name })), f.memberId, { valueKey: 'k', labelKey: 'l' })}</select>
        </div>
        <div class="chips cal-kinds">${KINDS.map((k) => `<label class="chip cal-chip cal-chip--${k.key}"><input type="checkbox" data-kind="${k.key}" ${f.kinds.has(k.key) ? 'checked' : ''} /> ${k.icon} ${k.label}</label>`).join('')}</div>
        <div data-cal></div>
      </section>`;

    const persist = () => sessionStorage.setItem(KEY, JSON.stringify({ ym: f.ym, clientId: f.clientId, memberId: f.memberId, kinds: [...f.kinds] }));

    const draw = () => {
      persist();
      const [y, m] = f.ym.split('-').map(Number);
      el.querySelector('[data-title]').textContent = `${MONTHS[m - 1]} ${y}`;
      const first = monthStart(f.ym);
      const lead = (parseDate(first).getDay() + 6) % 7; // Senin = 0
      const gridFrom = addDays(first, -lead);
      const last = toISODate(new Date(y, m, 0));
      const weeks = Math.ceil((lead + Number(last.slice(8))) / 7);
      const gridTo = addDays(gridFrom, weeks * 7 - 1);
      const evs = events(gridFrom, gridTo, f).filter((e) => f.kinds.has(e.kind));
      const order = Object.fromEntries(KINDS.map((k, i) => [k.key, i]));
      const t = today();
      let html = `<div class="cal">${DAYS.map((d, i) => `<div class="cal__dow ${i > 4 ? 'is-weekend' : ''}">${d}</div>`).join('')}`;
      for (let i = 0; i < weeks * 7; i++) {
        const d = addDays(gridFrom, i);
        const hol = holidayName(d);
        const items = evs
          .filter((e) => e.from <= d && e.to >= d && (!e.workdaysOnly || isWorkday(d)))
          .sort((a, b) => order[a.kind] - order[b.kind] || a.label.localeCompare(b.label));
        const max = 4;
        html += `<div class="cal__day ${d.slice(0, 7) !== f.ym ? 'is-out' : ''} ${!isWorkday(d) ? 'is-off' : ''} ${d === t ? 'is-today' : ''}" data-day="${d}">
          <div class="cal__num">${Number(d.slice(8))}${hol ? '<span class="cal__hol">libur</span>' : ''}</div>
          ${items.slice(0, max).map((e) => `<button type="button" class="cal__ev cal__ev--${e.kind}" title="${esc(e.title)}" ${e.href ? `data-href="${esc(e.href)}"` : ''}>${esc(e.label)}</button>`).join('')}
          ${items.length > max ? `<button type="button" class="cal__more" data-more="${d}">+${items.length - max} lainnya</button>` : ''}
        </div>`;
      }
      html += '</div>';
      const inMonth = evs.filter((e) => e.to >= first && e.from <= last);
      const count = (k) => inMonth.filter((e) => e.kind === k).length;
      html += `<p class="muted small cal-sum">${KINDS.filter((k) => f.kinds.has(k.key)).map((k) => `${k.icon} ${count(k.key)} ${k.label.toLowerCase()}`).join(' · ')}${master.holidays().length ? '' : ' · <b>Daftar libur nasional belum diisi</b> (Setting → Master Data)'}</p>`;
      const box = el.querySelector('[data-cal]');
      box.innerHTML = html;
      box.querySelectorAll('[data-href]').forEach((b) => (b.onclick = () => navigate(b.dataset.href)));
      box.querySelectorAll('[data-more]').forEach(
        (b) =>
          (b.onclick = () => {
            const cell = b.closest('.cal__day');
            const d = b.dataset.more;
            const items = evs.filter((e) => e.from <= d && e.to >= d && (!e.workdaysOnly || isWorkday(d))).sort((a, c) => order[a.kind] - order[c.kind]);
            b.remove();
            cell.querySelectorAll('.cal__ev').forEach((x) => x.remove());
            cell.insertAdjacentHTML('beforeend', items.map((e) => `<button type="button" class="cal__ev cal__ev--${e.kind}" title="${esc(e.title)}" ${e.href ? `data-href="${esc(e.href)}"` : ''}>${esc(e.label)}</button>`).join(''));
            cell.querySelectorAll('[data-href]').forEach((x) => (x.onclick = () => navigate(x.dataset.href)));
          })
      );
    };

    el.querySelectorAll('[data-nav-m]').forEach((b) => (b.onclick = () => ((f.ym = b.dataset.navM === '0' ? today().slice(0, 7) : shiftMonth(f.ym, Number(b.dataset.navM))), draw())));
    el.querySelectorAll('[data-f]').forEach((s) => s.addEventListener('change', () => ((f[s.dataset.f] = s.value), draw())));
    el.querySelectorAll('[data-kind]').forEach((c) => c.addEventListener('change', () => (c.checked ? f.kinds.add(c.dataset.kind) : f.kinds.delete(c.dataset.kind), draw())));
    draw();
  },
};
