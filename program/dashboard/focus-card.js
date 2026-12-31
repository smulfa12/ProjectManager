/**
 * Kartu "🎯 Fokus Saya" di Dashboard — untuk user yang login.
 *  Tab ☑️ To-do saya   : to-do pribadi + dari rekan (input cepat, @nama = assign, centang, ⋯ ubah / besok / jadikan activity / sematkan / hapus)
 *  Tab 📌 Perlu follow up : daftar otomatis (followup.service) + "Sudah di-FU" & "+ To-do"
 */
import * as todos from '../../service/todo.service.js';
import * as followup from '../../service/followup.service.js';
import * as projects from '../../service/project.service.js';
import * as activities from '../../service/activity.service.js';
import * as auth from '../../service/auth.service.js';
import * as clients from '../../service/client.service.js';
import * as members from '../../service/member.service.js';
import { openActivityForm } from '../activity/activity-form.js';
import { esc, badge, toast, attempt, openModal, options, confirmDialog } from '../../service/ui.service.js';
import { dateLabel, dayName, today, diffDays } from '../../service/format.service.js';

const TAB_KEY = 'pm.focus.tab';
const FU_LIMIT = 8;
const ss = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* abaikan */ } },
};

function when(d) {
  if (!d) return '';
  const n = diffDays(today(), d);
  if (n === 0) return 'hari ini';
  if (n === 1) return 'besok';
  if (n > 1 && n < 7) return `${dayName(d)}, ${dateLabel(d)}`;
  return dateLabel(d);
}

const projLabel = (id) => {
  const p = id ? projects.get(id) : null;
  return p ? p.jiraNo || p.code : '';
};

const firstName = (id) => String(members.get(id)?.name || '?').split(/\s+/)[0];

function todoRow(t) {
  const done = todos.isDone(t);
  const late = !done && t.dueDate && t.dueDate < today() ? diffDays(t.dueDate, today()) : 0;
  const code = projLabel(t.projectId);
  const from = todos.isFromOther(t);
  const to = todos.isToOther(t);
  const who = from
    ? `${!t.seenAt && !done ? '<span class="badge tone-red">🆕 baru</span> ' : ''}<span class="badge tone-amber" title="Di-assign oleh ${esc(members.get(t.memberId)?.name || '')}">dari ${esc(firstName(t.memberId))}</span>`
    : to ? `<span class="badge tone-amber" title="Dikerjakan ${esc(members.get(t.assigneeId)?.name || '')}">→ ${esc(firstName(t.assigneeId))}</span>` : '';
  const sub = [
    who,
    code ? `<a class="badge tone-purple" href="#/project/detail?id=${esc(t.projectId)}">${esc(code)}</a>` : t.clientId ? `<span class="badge tone-blue">${esc(clients.get(t.clientId)?.code || '')}</span>` : from || to ? '<span title="Tanpa client: hanya pembuat & penerima yang melihat">👤</span>' : '<span title="Tanpa client: hanya Anda yang melihat">🔒</span>',
    done ? `selesai ${String(todos.doneAt(t)).length > 10 ? new Date(todos.doneAt(t)).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : ''}${t.activityId && !t.doneAt ? ' lewat activity' : ''}` : t.dueDate && !late ? esc(when(t.dueDate)) : '',
    t.activityId ? `<a class="badge tone-teal" href="#/activity?view=table" title="Dijadikan activity">↳ activity</a>` : '',
  ].filter(Boolean).join(' · ');
  return `
    <li class="todo ${done ? 'todo--done' : ''}" data-id="${esc(t.id)}">
      <button type="button" class="todo__ck" data-ck aria-label="${done ? 'Batal selesai' : 'Tandai selesai'}">${done ? '✓' : ''}</button>
      <div class="todo__text"><span>${t.pinned ? '📌 ' : ''}${esc(t.title)}</span>${sub ? `<small>${sub}</small>` : ''}</div>
      ${late ? `<span class="badge tone-red">${late} hari lewat</span>` : ''}
      <div class="todo__menu"><button type="button" class="btn btn--icon btn--ghost btn--sm" data-more aria-label="Pilihan">⋯</button></div>
    </li>`;
}

function todoTab() {
  if (!todos.available()) {
    return `<div class="alert alert--info small">☑️ Fitur to-do belum aktif: tabel <code>pm_todos</code> belum ada di database.
      ${auth.isAdmin() ? 'Jalankan <b>migrasi 025</b> di Supabase (Pengaturan → Data, Backup &amp; Database → Database).' : 'Minta admin menjalankan migrasi 025.'}</div>`;
  }
  if (todos.viewingOther()) return '<p class="muted small todo-empty">🔒 To-do bersifat pribadi, jadi tidak ditampilkan saat "lihat sebagai" user lain.</p>';
  const groups = todos.groups();
  const hist = todos.history().length;
  return `
    <form class="todo-add" data-add autocomplete="off">
      <input class="input" name="q" data-q placeholder="Tulis to-do… mis. Telpon PIC bank #BV-5600 besok" maxlength="300" />
      <button class="btn btn--primary">Tambah</button>
    </form>
    <div class="todo-ac hidden" data-ac role="listbox"></div>
    <div class="todo-hint small muted" data-hint>Tanggal: <code>besok</code>, <code>jumat</code>, <code>23/12</code> · project / client: <code>#No Jira</code> <code>#BNU</code> · assign: <code>@nama</code></div>
    ${groups.length
      ? groups.map(([k, label, items]) => `<div class="todo-grp ${k === 'late' ? 'text-red' : ''}">${label}</div><ul class="todo-list">${items.map(todoRow).join('')}</ul>`).join('')
      : '<p class="muted small todo-empty">Belum ada to-do. Ketik di atas lalu Enter. 🎯</p>'}
    ${hist ? `<div class="todo-foot"><button type="button" class="btn btn--ghost btn--sm" data-history>Lihat ${hist} to-do yang sudah selesai</button></div>` : ''}
    <p class="muted small todo-foot">👥 To-do dengan project / client terlihat oleh tim yang meng-handle client itu (tab Tim). 🔒 Tanpa client = hanya Anda. ✋ <code>@nama</code> = minta rekan mengerjakan.</p>`;
}

function fuRow(i, hidden) {
  const sev = i.severity <= 1 ? 'red' : i.severity <= 2 ? 'amber' : 'gray';
  return `
    <li class="fu-row" data-fu="${esc(i.kind + ':' + i.id)}">
      <span class="dot tone-${sev}"></span>
      <div class="todo__text">
        <span><a href="${esc(i.href)}"><b>${esc(i.jira || i.code)}</b></a>${i.kind === 'activity' ? ' <span class="badge tone-teal">activity</span>' : ''} ${esc(i.title)}</span>
        <small>${esc(i.client)}${i.target ? ` · target <span class="${i.target < today() ? 'text-red' : ''}">${dateLabel(i.target)}</span>` : ''} · ${i.reasons.map((r) => badge(r.text, r.tone)).join(' ')}</small>
      </div>
      <div class="fu-row__act">${hidden
        ? '<button type="button" class="btn btn--ghost btn--sm" data-unfu>Tampilkan lagi</button>'
        : `${todos.available() ? '<button type="button" class="btn btn--ghost btn--sm" data-did>✓ Sudah di-FU</button><button type="button" class="btn btn--ghost btn--sm" data-totodo>+ To-do</button>' : ''}`}</div>
    </li>`;
}

function fuTab(items, state) {
  const shown = items.filter((i) => !todos.snoozed(i));
  const hidden = items.filter((i) => todos.snoozed(i));
  const list = state.fuAll ? shown : shown.slice(0, FU_LIMIT);
  return `
    ${shown.length ? `<ul class="todo-list">${list.map((i) => fuRow(i, false)).join('')}</ul>` : '<p class="muted small todo-empty">🎉 Tidak ada pekerjaan yang perlu di-follow up saat ini.</p>'}
    <div class="todo-foot">
      ${shown.length > FU_LIMIT ? `<button type="button" class="btn btn--ghost btn--sm" data-fu-all>${state.fuAll ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${shown.length})`}</button>` : ''}
      ${hidden.length ? `<button type="button" class="btn btn--ghost btn--sm" data-fu-hidden>${state.showHidden ? 'Sembunyikan' : `Disembunyikan ${hidden.length} yang sudah di-FU · tampilkan`}</button>` : ''}
    </div>
    ${state.showHidden && hidden.length ? `<ul class="todo-list todo-list--muted">${hidden.map((i) => fuRow(i, true)).join('')}</ul>` : ''}`;
}

function teamTab(state, meId) {
  if (!todos.available()) return todoTab();
  const allowed = clients.list().filter((c) => auth.canClient(c.id));
  const rows = todos.team({ clientId: state.teamClient });
  const byClient = new Map();
  rows.forEach((t) => byClient.set(t.clientId, [...(byClient.get(t.clientId) || []), t]));
  const row = (t) => {
    const done = todos.isDone(t);
    const late = !done && t.dueDate && t.dueDate < today() ? diffDays(t.dueDate, today()) : 0;
    const rid = todos.responsible(t);
    const m = members.get(rid);
    const code = projLabel(t.projectId);
    return `<li class="todo todo--ro ${done ? 'todo--done' : ''}">
      <span class="todo__ck" aria-hidden="true">${done ? '✓' : ''}</span>
      <div class="todo__text"><span>${esc(t.title)}</span>
        <small><b>${esc(m?.name || '-')}${rid === meId ? ' (Anda)' : ''}</b>${t.assigneeId && t.assigneeId !== t.memberId ? ` <span class="muted">· dari ${esc(firstName(t.memberId))}</span>` : ''}${code ? ` · <a class="badge tone-purple" href="#/project/detail?id=${esc(t.projectId)}">${esc(code)}</a>` : ''}${t.dueDate && !late && !done ? ` · ${esc(when(t.dueDate))}` : ''}${done ? ' · selesai hari ini' : ''}</small></div>
      ${late ? `<span class="badge tone-red">${late} hari lewat</span>` : ''}
    </li>`;
  };
  return `
    <div class="todo-add">
      <select class="input input--sm" data-team-client>${options(allowed, state.teamClient, { valueKey: 'id', labelKey: (c) => `${c.code} — ${c.name}`, empty: 'Semua client' })}</select>
    </div>
    ${rows.length
      ? [...byClient].map(([cid, list]) => `<div class="todo-grp">${esc(clients.get(cid)?.code || '-')} · ${esc(clients.get(cid)?.name || '')} <span class="muted">${list.filter((t) => !todos.isDone(t)).length}</span></div><ul class="todo-list">${list.map(row).join('')}</ul>`).join('')
      : '<p class="muted small todo-empty">Belum ada to-do tim untuk client ini. To-do yang diberi <code>#No Jira</code> atau <code>#kode client</code> tampil di sini.</p>'}
    <p class="muted small todo-foot">👀 Hanya bisa dilihat — to-do diubah oleh pembuatnya (penerima bisa mencentang selesai). Tampil: client yang Anda handle${auth.isAdmin() ? ' (admin: semua client)' : ''}.</p>`;
}

/** Pasang kartu di `box`. Menggambar ulang dirinya sendiri setelah setiap aksi. */
export function mountFocus(box) {
  const me = auth.currentMember();
  if (!me) {
    box.innerHTML = auth.isAdmin()
      ? `<section class="card focus"><div class="card__head"><h2>🎯 Fokus Saya</h2></div>
          <p class="muted small">Akun Anda belum terdaftar sebagai user di Pengaturan → User & Akses, jadi to-do & follow up pribadi belum bisa ditampilkan.</p></section>`
      : '';
    return;
  }
  todos.cleanup();
  const state = { tab: ['fu', 'team'].includes(ss.get(TAB_KEY)) ? ss.get(TAB_KEY) : 'todo', fuAll: false, showHidden: false, teamClient: '' };

  const draw = (focusInput = false) => {
    const fu = followup.forMember(me);
    const fuShown = fu.filter((i) => !todos.snoozed(i));
    const open = todos.available() ? todos.list().filter((t) => !todos.isDone(t)) : [];
    const late = todos.overdue().length;
    const urgent = fuShown.filter((i) => i.severity <= 1).length;
    box.innerHTML = `
      <section class="card focus">
        <div class="card__head">
          <h2>🎯 Fokus Saya — ${esc(me.name)}</h2>
          <span class="small muted"><b>${open.length}</b> to-do${late ? ` · <span class="text-red">${late} terlambat</span>` : ''} · ${fuShown.length} follow up${urgent ? ` · <span class="text-red">${urgent} mendesak</span>` : ''}</span>
        </div>
        <div class="tabs focus__tabs" role="tablist">
          <button type="button" class="tab ${state.tab === 'todo' ? 'tab--on' : ''}" data-ftab="todo">☑️ To-do saya <span class="tab__count">${open.length}</span></button>
          <button type="button" class="tab ${state.tab === 'fu' ? 'tab--on' : ''}" data-ftab="fu">📌 Perlu follow up <span class="tab__count">${fuShown.length}</span></button>
          <button type="button" class="tab ${state.tab === 'team' ? 'tab--on' : ''}" data-ftab="team">👥 Tim <span class="tab__count">${todos.available() ? todos.team().filter((t) => !todos.isDone(t)).length : 0}</span></button>
        </div>
        <div class="focus__body">${state.tab === 'todo' ? todoTab() : state.tab === 'team' ? teamTab(state, auth.realMember()?.id) : fuTab(fu, state)}</div>
      </section>`;
    bind(fu);
    if (focusInput) box.querySelector('[data-q]')?.focus();
    // to-do baru dari rekan sudah terlihat di daftar → lonceng tidak lagi menghitungnya
    if (state.tab === 'todo' && todos.available()) todos.markSeen().catch(() => {});
  };

  const run = async (fn, msg, focusInput = false) => {
    const ok = await attempt(async () => (await fn(), true), msg);
    draw(focusInput);
    return ok;
  };
  const byId = (el) => todos.list().find((t) => t.id === el.closest('[data-id]')?.dataset.id);

  function bind(fu) {
    box.querySelectorAll('[data-ftab]').forEach((b) => (b.onclick = () => {
      state.tab = b.dataset.ftab;
      ss.set(TAB_KEY, state.tab);
      draw();
    }));
    box.querySelector('[data-team-client]')?.addEventListener('change', (e) => ((state.teamClient = e.target.value), draw()));
    // --- to-do
    const form = box.querySelector('[data-add]');
    if (form) {
      const input = form.querySelector('[data-q]');
      const hint = box.querySelector('[data-hint]');
      const base = hint.innerHTML;
      const ac = box.querySelector('[data-ac]');
      let acList = [];
      let acIdx = 0;
      const acClose = () => ((acList = []), ac.classList.add('hidden'));
      const acPick = (m) => {
        const pos = input.selectionStart ?? input.value.length;
        const head = input.value.slice(0, pos).replace(/@[\w.-]*$/, `@${todos.handleOf(m)} `);
        input.value = head + input.value.slice(pos).replace(/^\S*\s?/, '');
        input.setSelectionRange(head.length, head.length);
        acClose();
        input.focus();
        input.oninput();
      };
      const acShow = () => {
        const pos = input.selectionStart ?? input.value.length;
        const mt = input.value.slice(0, pos).match(/(?:^|\s)@([\w.-]*)$/);
        if (!mt) return acClose();
        const q = mt[1].toLowerCase();
        acList = todos.assignees().filter((m) => m.id !== me.id && (!q || todos.handleOf(m).includes(q) || m.name.toLowerCase().includes(q))).slice(0, 6);
        acIdx = 0;
        if (!acList.length) return acClose();
        ac.innerHTML = acList.map((m, i) => `<button type="button" role="option" class="${i === acIdx ? 'on' : ''}" data-ac-i="${i}"><b>${esc(m.name)}</b> <span class="muted">@${esc(todos.handleOf(m))}</span></button>`).join('');
        ac.classList.remove('hidden');
      };
      ac.onmousedown = (e) => e.preventDefault(); // jangan hilangkan fokus input
      ac.onclick = (e) => {
        const i = e.target.closest('[data-ac-i]')?.dataset.acI;
        if (i != null) acPick(acList[Number(i)]);
      };
      input.onkeydown = (e) => {
        if (!acList.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          acIdx = (acIdx + (e.key === 'ArrowDown' ? 1 : acList.length - 1)) % acList.length;
          ac.querySelectorAll('[data-ac-i]').forEach((b, i) => b.classList.toggle('on', i === acIdx));
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          acPick(acList[acIdx]);
        } else if (e.key === 'Escape') acClose();
      };
      input.onblur = () => setTimeout(acClose, 150);
      input.oninput = () => {
        const p = todos.parse(input.value);
        const tone = { date: 'blue', client: 'teal', member: 'amber' };
        hint.innerHTML = p.tokens.length ? `Dikenali: ${p.tokens.map((t) => `<span class="badge tone-${tone[t.kind] || 'purple'}">${t.kind === 'date' ? '📅 ' + esc(when(p.dueDate)) : t.kind === 'member' ? '✋ ' + esc(t.label) : '#' + esc(t.label)}</span>`).join(' ')}` : base;
        acShow();
      };
      form.onsubmit = (e) => {
        e.preventDefault();
        const p = todos.parse(input.value);
        if (!p.title) return toast('Tulis to-do-nya dulu', 'error');
        run(() => todos.add(p), p.assigneeId ? `✋ To-do dikirim ke ${members.get(p.assigneeId)?.name || ''}` : null, true);
      };
    }
    box.querySelectorAll('[data-ck]').forEach((b) => (b.onclick = () => {
      const t = byId(b);
      if (t) run(() => todos.toggle(t), todos.isDone(t) ? null : '✓ To-do selesai');
    }));
    box.querySelectorAll('[data-more]').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      openMenu(b, byId(b));
    }));
    box.querySelector('[data-history]')?.addEventListener('click', openHistory);
    box.querySelectorAll('.todo').forEach(swipe);
    // --- follow up
    const itemOf = (el) => fu.find((i) => `${i.kind}:${i.id}` === el.closest('[data-fu]').dataset.fu);
    box.querySelectorAll('[data-did]').forEach((b) => (b.onclick = () => openFollowedUp(itemOf(b))));
    box.querySelectorAll('[data-totodo]').forEach((b) => (b.onclick = () => {
      const i = itemOf(b);
      run(() => todos.add({ title: `FU ${i.jira || i.code} — ${i.title}`, dueDate: today(), projectId: i.kind === 'project' ? i.id : activities.get(i.id)?.projectId || '' }), '☑️ Ditambahkan ke to-do hari ini');
    }));
    box.querySelectorAll('[data-unfu]').forEach((b) => (b.onclick = () => run(() => todos.unmark(itemOf(b)), 'Ditampilkan lagi')));
    box.querySelector('[data-fu-all]')?.addEventListener('click', () => ((state.fuAll = !state.fuAll), draw()));
    box.querySelector('[data-fu-hidden]')?.addEventListener('click', () => ((state.showHidden = !state.showHidden), draw()));
  }

  /* Geser ke kiri (HP) = selesai. */
  function swipe(li) {
    let x0 = null;
    let dx = 0;
    li.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || e.target.closest('button,a')) return;
      x0 = e.clientX;
      dx = 0;
    });
    li.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      dx = Math.min(0, e.clientX - x0);
      li.style.transform = `translateX(${Math.max(dx, -100)}px)`;
      li.classList.toggle('todo--swipe', dx < -70);
    });
    const end = () => {
      if (x0 === null) return;
      x0 = null;
      li.style.transform = '';
      li.classList.remove('todo--swipe');
      if (dx < -70) {
        const t = byId(li);
        if (t) run(() => todos.toggle(t), todos.isDone(t) ? null : '✓ To-do selesai');
      }
    };
    li.addEventListener('pointerup', end);
    li.addEventListener('pointercancel', end);
  }

  function openMenu(btn, t) {
    if (!t) return;
    document.querySelector('.todo-pop')?.remove();
    const owner = todos.isOwner(t);
    const items = [
      ...(owner ? [['edit', '✏️ Ubah']] : []),
      ...(todos.isDone(t) ? [] : [['later', '📅 Pindah ke hari kerja berikutnya']]),
      ...(t.activityId ? [['act-open', '🗓️ Buka activity']] : owner ? [['act', '🗓️ Jadikan activity']] : []),
      ...(owner ? [['pin', t.pinned ? '📌 Lepas sematan' : '📌 Sematkan di atas'], ['del', '🗑 Hapus']] : []),
      ...(owner ? [] : [['info', `ℹ️ Dari ${members.get(t.memberId)?.name || '-'} — ubah isi oleh pembuatnya`]]),
    ];
    const pop = document.createElement('div');
    pop.className = 'todo-pop';
    pop.setAttribute('role', 'menu');
    pop.innerHTML = items.map(([k, l]) => `<button type="button" role="menuitem" data-k="${k}" class="${k === 'del' ? 'text-red' : ''}">${l}</button>`).join('');
    btn.parentNode.appendChild(pop);
    pop.querySelector('button')?.focus();
    const close = () => {
      pop.remove();
      document.removeEventListener('click', close);
    };
    setTimeout(() => document.addEventListener('click', close), 0);
    pop.onclick = (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (!k) return;
      close();
      if (k === 'info') return;
      if (k === 'edit') openEdit(t);
      if (k === 'later') run(() => todos.postpone(t), '📅 Dipindah ke hari kerja berikutnya');
      if (k === 'act') toActivity(t);
      if (k === 'act-open') location.hash = '#/activity?view=table';
      if (k === 'pin') run(() => todos.update(t.id, { pinned: !t.pinned }));
      if (k === 'del') confirmDialog(`Hapus to-do "${t.title}"?`).then((ok) => ok && run(() => todos.remove(t.id), 'To-do dihapus'));
    };
  }

  function openEdit(t) {
    const list = projects.list();
    const modal = openModal({
      title: '✏️ Ubah to-do',
      body: `
        <form class="form" data-f>
          <label class="field"><span>To-do</span><input class="input" name="title" value="${esc(t.title)}" required maxlength="300" /></label>
          <div class="grid grid--2">
            <label class="field"><span>Tanggal</span><input class="input" type="date" name="dueDate" value="${esc(t.dueDate || '')}" /></label>
            <label class="field"><span>Project</span><select class="input" name="projectId">${options(list, t.projectId, { valueKey: 'id', labelKey: (p) => `${p.jiraNo || p.code} — ${p.title || p.type}`, empty: '— Tanpa project —' })}</select></label>
          </div>
          <label class="field"><span>Dikerjakan oleh</span><select class="input" name="assigneeId">${options(todos.assignees().filter((m) => m.id !== me.id), t.assigneeId, { valueKey: 'id', labelKey: 'name', empty: '— Saya sendiri —' })}</select>
            <small class="muted">Pilih rekan → to-do muncul di To-do mereka. Mereka bisa mencentang selesai & memindah tanggal.</small></label>
          <label class="field"><span>Client (bila tanpa project)</span><select class="input" name="clientId">${options(clients.list().filter((c) => auth.canClient(c.id)), t.clientId, { valueKey: 'id', labelKey: (c) => `${c.code} — ${c.name}`, empty: '— Tanpa client (pribadi) —' })}</select>
            <small class="muted">Ada project / client → terlihat oleh tim yang meng-handle client itu. Tanpa keduanya → hanya Anda.</small></label>
          <div class="form-actions"><button type="button" class="btn btn--ghost" data-close>Batal</button><button class="btn btn--primary">Simpan</button></div>
        </form>`,
    });
    const f = modal.el.querySelector('[data-f]');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f).entries());
      if (await run(() => todos.update(t.id, v), 'To-do disimpan')) modal.close();
    };
  }

  function toActivity(t) {
    const d = t.dueDate && t.dueDate >= today() ? t.dueDate : today();
    openActivityForm({
      preset: { title: t.title, projectId: t.projectId || '', memberId: me.id, status: 'todo', planStart: d, planEnd: d },
      onSaved: (a) => a?.id && run(() => todos.update(t.id, { activityId: a.id }), '↳ To-do terhubung ke activity — ikut selesai saat activity Done'),
    });
  }

  function openHistory() {
    const rows = todos.history();
    const modal = openModal({
      title: `✅ To-do selesai (${rows.length})`,
      body: `<ul class="todo-list">${rows.map((t) => `
        <li class="todo todo--done" data-id="${esc(t.id)}">
          <div class="todo__text"><span>${esc(t.title)}</span><small>${projLabel(t.projectId) ? esc(projLabel(t.projectId)) + ' · ' : ''}selesai ${dateLabel(String(todos.doneAt(t)).slice(0, 10))}</small></div>
          <button type="button" class="btn btn--ghost btn--sm" data-undo>Batal selesai</button>
          ${todos.isOwner(t) ? '<button type="button" class="btn btn--icon btn--ghost btn--sm" data-del aria-label="Hapus">🗑</button>' : ''}
        </li>`).join('')}</ul>`,
    });
    modal.el.querySelectorAll('[data-undo]').forEach((b) => (b.onclick = async () => {
      await run(() => todos.toggle(byId(b)), 'To-do dibuka lagi');
      b.closest('li').remove();
    }));
    modal.el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      await run(() => todos.remove(b.closest('[data-id]').dataset.id), 'To-do dihapus');
      b.closest('li').remove();
    }));
  }

  function openFollowedUp(i) {
    const isProject = i.kind === 'project';
    const modal = openModal({
      title: `✓ Sudah di-follow up — ${i.jira || i.code}`,
      body: `
        <form class="form" data-f>
          <p class="small muted">${esc(i.title)}</p>
          ${isProject ? '<label class="field"><span>Catatan (masuk History project)</span><textarea class="input" name="note" rows="2" placeholder="mis. Sudah WA PIC bank, UAT dijadwalkan Kamis"></textarea></label>' : ''}
          <div class="grid grid--2">
            <label class="field"><span>Sembunyikan selama</span><select class="input" name="days">
              <option value="1">1 hari kerja</option><option value="3" selected>3 hari kerja</option><option value="5">5 hari kerja</option><option value="10">10 hari kerja</option></select></label>
            <label class="check" style="align-self:end"><input type="checkbox" name="remind" checked /> Buat to-do "cek lagi"</label>
          </div>
          <p class="small muted">Item muncul lagi setelah itu, atau lebih cepat bila jadi lebih mendesak (mis. SLA makin dekat).</p>
          <div class="form-actions"><button type="button" class="btn btn--ghost" data-close>Batal</button><button class="btn btn--primary">Simpan</button></div>
        </form>`,
    });
    const f = modal.el.querySelector('[data-f]');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f).entries());
      const ok = await run(async () => {
        if (isProject && v.note?.trim()) await projects.addNote(i.id, `FU: ${v.note.trim()}`, { updateRemark: false });
        const until = await todos.markFollowedUp(i, Number(v.days) || 3);
        if (v.remind) await todos.add({ title: `Cek lagi: ${i.jira || i.code} — ${i.title}`, dueDate: until, projectId: isProject ? i.id : '' });
      }, `✓ ${i.jira || i.code} ditandai sudah di-FU`);
      if (ok) modal.close();
    };
  }

  draw();
}

