/**
 * Menu — Weekly Meeting
 * Isi History Update cepat saat meeting mingguan: semua project dalam satu tabel,
 * ketik update → Enter (simpan & lanjut ke baris berikutnya), ubah status langsung,
 * dan salin notulen meeting. Klik nama project → pop-up semua update (Sebelumnya / Berikutnya).
 */
import * as projects from '../../service/project.service.js';
import * as clients from '../../service/client.service.js';
import * as master from '../../service/master.service.js';
import * as members from '../../service/member.service.js';
import * as activities from '../../service/activity.service.js';
import * as sdlc from '../../service/sdlc.service.js';
import { esc, pageHeader, options, emptyState, badge, toast, openModal } from '../../service/ui.service.js';
import { today, dateLabel, dateTimeLabel } from '../../service/format.service.js';
import { jiraLink } from '../shared/project-table.js';

const KEY = 'pm.meeting';

/** Catatan update terakhir (bukan "Dibuat"). */
const lastNote = (id) => projects.history(id).find((h) => h.action !== 'create' && h.note);
/**
 * Activity yang sedang berjalan untuk project: step SDLC aktif (step pertama yang belum selesai),
 * atau activity To Do / In Progress / Review dengan target terdekat. (Activity SLA tidak termasuk.)
 */
function currentActivity(p) {
  const step = sdlc.progress(p).find((r) => r.activity && !r.done);
  if (step) return step.activity;
  return (
    activities
      .ofProject(p.id)
      .filter((a) => !a.id.startsWith('sla-') && master.isActiveWork(a))
      .sort((a, b) => (a.planEnd || '9').localeCompare(b.planEnd || '9'))[0] || null
  );
}
const actLabel = (a) => sdlc.stepName(a) || a.title;
const actText = (a) => `${master.activityStatus(a.status).label} ${a.progress || 0}%`;

/** Nomor Jira untuk urutan: "BV-5597" → 5597, tanpa angka → null. */
const jiraNumber = (p) => {
  const m = /(\d+)/.exec(String(p.jiraNo || ''));
  return m ? Number(m[1]) : null;
};
/** Sudah ada update di tanggal meeting? */
const updatedOn = (id, date) => projects.history(id).some((h) => h.action === 'note' && h.createdAt.slice(0, 10) === date);

export default {
  path: '/meeting',
  title: 'Weekly Meeting',
  autoRefresh: false, // jangan render ulang saat sedang mengetik
  render(el) {
    let saved = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY)) || {};
    } catch { /* abaikan */ }
    const f = { date: today(), clientId: '', pic: '', type: '', scope: 'open', q: '', hideDone: false, sort: 'client', ...saved, date: saved.date || today() };
    const pics = [...new Set(projects.list().map((p) => p.picMlpt).filter(Boolean))].sort();
    // pilihan PIC MLPT saat mengganti: PIC yang sudah ada + nama user tim
    const picChoices = [...new Set([...pics, ...members.visible().map((m) => m.name)])].sort();
    // pilihan PIC Bank per client: PIC terdaftar di client + yang pernah dipakai di project
    const bankChoices = (cid) => [...new Set([...clients.pics(cid).map((x) => x.name), ...projects.list().filter((x) => x.clientId === cid).map((x) => (x.picBank || '').trim()).filter(Boolean).sort()])];

    el.innerHTML = `
      ${pageHeader({ title: 'Weekly Meeting', subtitle: 'Isi update project cepat saat meeting — ketik lalu Enter untuk simpan & lanjut', icon: '📝',
        actions: '<button class="btn btn--ghost" data-minutes>📋 Salin notulen</button><button class="btn btn--primary" data-save-all>💾 Simpan semua</button>' })}
      <div class="card meeting-bar">
        <label class="field"><span>Tanggal meeting</span><input class="input input--sm" type="date" data-f="date" value="${esc(f.date)}" /></label>
        <label class="field"><span>Client</span><select class="input input--sm" data-f="clientId">${options(clients.list(), f.clientId, { valueKey: 'id', labelKey: 'name', empty: 'Semua client' })}</select></label>
        <label class="field"><span>PIC MLPT</span><select class="input input--sm" data-f="pic">${options(pics, f.pic, { empty: 'Semua PIC' })}</select></label>
        <label class="field"><span>Tipe</span><select class="input input--sm" data-f="type">${options(master.types(), f.type, { empty: 'Semua tipe' })}</select></label>
        <label class="field"><span>Status</span><select class="input input--sm" data-f="scope">
          <option value="open" ${f.scope === 'open' ? 'selected' : ''}>Belum selesai</option><option value="" ${!f.scope ? 'selected' : ''}>Semua</option>
          ${options(master.statusNames(), f.scope)}</select></label>
        <label class="field"><span>Urutkan</span><select class="input input--sm" data-f="sort">${options(
          [{ k: 'client', l: 'Client → PIC' }, { k: 'jira', l: 'No Jira (kecil → besar)' }, { k: 'jira-desc', l: 'No Jira (besar → kecil)' }], f.sort, { valueKey: 'k', labelKey: 'l' })}</select></label>
        <label class="field meeting-search"><span>Cari</span><input class="input input--sm" data-f="q" value="${esc(f.q)}" placeholder="No Jira, nama project, PIC…" /></label>
        <label class="check small"><input type="checkbox" data-f="hideDone" ${f.hideDone ? 'checked' : ''} /> Sembunyikan yang sudah diupdate</label>
      </div>
      <div class="meeting-progress" data-progress></div>
      <div data-body></div>`;

    const body = el.querySelector('[data-body]');
    let rows = [];

    const filtered = () =>
      projects
        .list()
        .filter((p) => !f.clientId || p.clientId === f.clientId)
        .filter((p) => !f.pic || p.picMlpt === f.pic)
        .filter((p) => !f.type || p.type === f.type)
        .filter((p) => (f.scope === 'open' ? !master.isClosed(p.status) : !f.scope || p.status === f.scope))
        .filter((p) => projects.matches(p, f.q))
        .filter((p) => !f.hideDone || !updatedOn(p.id, f.date))
        .sort((a, b) => {
          if (f.sort === 'jira' || f.sort === 'jira-desc') {
            // nomor Jira (BV-5597 → 5597); tanpa nomor (Channel, dll.) di akhir
            const na = jiraNumber(a);
            const nb = jiraNumber(b);
            if (na === null || nb === null) return (na === null) - (nb === null) || String(a.jiraNo || '').localeCompare(String(b.jiraNo || ''));
            return f.sort === 'jira' ? na - nb : nb - na;
          }
          return clients.nameOf(a.clientId).localeCompare(clients.nameOf(b.clientId)) || (a.picMlpt || '').localeCompare(b.picMlpt || '') || (jiraNumber(a) ?? 1e9) - (jiraNumber(b) ?? 1e9);
        });

    function progress() {
      const all = projects
        .list()
        .filter((p) => (!f.clientId || p.clientId === f.clientId) && (!f.pic || p.picMlpt === f.pic) && (!f.type || p.type === f.type))
        .filter((p) => (f.scope === 'open' ? !master.isClosed(p.status) : !f.scope || p.status === f.scope));
      const done = all.filter((p) => updatedOn(p.id, f.date)).length;
      const pct = all.length ? Math.round((done / all.length) * 100) : 0;
      el.querySelector('[data-progress]').innerHTML = `
        <div class="util">${`<div class="progress tone-${pct === 100 ? 'green' : 'blue'}"><span style="width:${pct}%"></span></div>`}<span>${pct}%</span></div>
        <span class="small"><b>${done}</b> dari ${all.length} project sudah diupdate tanggal ${dateLabel(f.date)}</span>`;
    }

    /** Sel Step / Activity berjalan: status & progress bisa diubah saat meeting. */
    const actCell = (p) => {
      const a = currentActivity(p);
      if (!a) return `<span class="muted small">Belum ada activity · <a href="#/project/detail?id=${esc(p.id)}&tab=timeline" target="_blank" rel="noopener">buat timeline</a></span>`;
      const late = a.planEnd && a.planEnd < today() && a.status !== 'done';
      return `
        <div class="small meeting-act__name" title="${esc(a.title)}"><b>${esc(actLabel(a))}</b> <span class="${late ? 'text-red' : 'muted'}">· s/d ${dateLabel(a.planEnd)}${late ? ' ⚠' : ''}</span></div>
        <div class="meeting-act__ctl" data-aid="${esc(a.id)}">
          <select class="input input--sm" data-act-status data-nosearch>${options(master.ACTIVITY_STATUS, a.status, { valueKey: 'key', labelKey: 'label' })}</select>
          <input class="input input--sm num" type="number" min="0" max="100" step="10" data-act-progress value="${esc(a.progress || 0)}" title="Progress %" /><span class="small muted">%</span>
        </div>`;
    };

    const lastCell = (p) => {
      const h = lastNote(p.id);
      return h ? `<small class="muted">${dateLabel(h.createdAt.slice(0, 10))}</small><div class="clamp">${esc(h.note)}</div>` : `<span class="muted small">${esc(p.remark || 'Belum ada update')}</span>`;
    };

    function draw() {
      sessionStorage.setItem(KEY, JSON.stringify(f));
      rows = filtered();
      progress();
      if (!rows.length) {
        body.innerHTML = `<div class="card">${emptyState('📝', 'Tidak ada project', f.hideDone ? 'Semua project di filter ini sudah diupdate 🎉' : 'Ubah filter di atas.')}</div>`;
        return;
      }
      let lastClient = null;
      body.innerHTML = `
        <div class="card card--flush"><div class="table-wrap">
          <table class="table meeting-table">
            <thead><tr><th class="meeting-project">Project</th><th>PIC MLPT</th><th>PIC Bank</th><th>Status</th><th>Step / Activity berjalan</th><th style="width:24%">Update ${dateLabel(f.date)}</th><th style="width:22%">Update terakhir</th><th></th></tr></thead>
            <tbody>
              ${rows
                .map((p) => {
                  const grouped = f.sort === 'client';
                  const head = grouped && p.clientId !== lastClient ? `<tr class="meeting-group"><td colspan="8"><span class="row gap-sm">${clients.get(p.clientId)?.logo ? clients.logoHtml(clients.get(p.clientId), 22) : '🏦'} ${esc(clients.nameOf(p.clientId))}</span></td></tr>` : '';
                  lastClient = p.clientId;
                  const done = updatedOn(p.id, f.date);
                  return `${head}
                  <tr data-pid="${esc(p.id)}" class="${done ? 'is-done' : ''}">
                    <td class="meeting-project">
                      <a class="meeting-title project-link" href="#/project/detail?id=${esc(p.id)}&tab=history" target="_blank" rel="noopener" data-peek title="Lihat semua update (Ctrl+klik = buka project di tab baru)">${esc(p.title || p.outstanding || p.code)}</a>
                      <div class="small muted nowrap">${jiraLink(p)} · ${esc(p.type || '-')}${grouped ? '' : ` · ${esc(clients.get(p.clientId)?.code || '')}`}</div>
                    </td>
                    <td><input class="input input--sm meeting-pic" data-pic list="pm-meeting-pics" value="${esc(p.picMlpt || '')}" placeholder="PIC MLPT" /></td>
                    <td><input class="input input--sm meeting-pic" data-pic-bank list="pm-meeting-bank-${esc(p.clientId)}" value="${esc(p.picBank || '')}" placeholder="PIC Bank" /></td>
                    <td><select class="input input--sm" data-status data-nosearch>${options(master.statusNames(), p.status)}</select></td>
                    <td class="meeting-act" data-act-cell>${actCell(p)}</td>
                    <td><textarea class="input meeting-note" rows="1" data-note placeholder="Ketik update…" title="Enter = simpan & lanjut · Shift+Enter = baris baru"></textarea></td>
                    <td data-last>${lastCell(p)}</td>
                    <td class="actions"><span data-flag>${done ? badge('✓ diupdate', 'green') : ''}</span></td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
          <datalist id="pm-meeting-pics">${options(picChoices)}</datalist>
          ${[...new Set(rows.map((p) => p.clientId))].map((cid) => `<datalist id="pm-meeting-bank-${esc(cid)}">${options(bankChoices(cid))}</datalist>`).join('')}
        </div></div>`;

      body.querySelectorAll('[data-peek]').forEach((a) =>
        a.addEventListener('click', (e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return; // buka tab baru seperti biasa
          e.preventDefault();
          peek(a.closest('tr').dataset.pid);
        })
      );
      body.querySelectorAll('[data-note]').forEach((ta) => {
        ta.addEventListener('input', () => {
          ta.style.height = 'auto';
          ta.style.height = ta.scrollHeight + 'px';
          ta.closest('tr').classList.toggle('is-dirty', Boolean(ta.value.trim()));
        });
        ta.addEventListener('keydown', async (e) => {
          if (e.key !== 'Enter' || e.shiftKey) return;
          e.preventDefault();
          const tr = ta.closest('tr');
          await saveRow(tr);
          // lanjut ke baris berikutnya
          let next = tr.nextElementSibling;
          while (next && !next.querySelector('[data-note]')) next = next.nextElementSibling;
          next?.querySelector('[data-note]').focus();
        });
      });
      // status / PIC MLPT / PIC Bank berubah → baris ditandai belum disimpan; Enter di PIC = simpan
      body.querySelectorAll('[data-act-cell]').forEach(bindAct);
      body.querySelectorAll('[data-status],[data-pic],[data-pic-bank]').forEach((inp) => {
        const mark = () => {
          const tr = inp.closest('tr');
          const p = projects.get(tr.dataset.pid);
          tr.classList.toggle('is-dirty', changes(tr, p).length > 0 || Boolean(actChange(tr)) || Boolean(tr.querySelector('[data-note]').value.trim()));
        };
        inp.addEventListener('change', mark);
        inp.addEventListener('input', mark);
        if (inp.tagName === 'INPUT')
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              saveRow(inp.closest('tr'));
            }
          });
      });
    }

    /** Pasang listener sel activity: tandai berubah; Done → progress 100; progress > 0 di To Do → In Progress. */
    function bindAct(cell) {
      const ctl = cell.querySelector('[data-aid]');
      if (!ctl) return;
      const st = ctl.querySelector('[data-act-status]');
      const pr = ctl.querySelector('[data-act-progress]');
      const mark = () => {
        const tr = cell.closest('tr');
        tr.classList.toggle('is-dirty', changes(tr, projects.get(tr.dataset.pid)).length > 0 || Boolean(actChange(tr)) || Boolean(tr.querySelector('[data-note]').value.trim()));
      };
      st.addEventListener('change', () => {
        if (st.value === 'done') pr.value = 100;
        mark();
      });
      pr.addEventListener('input', () => {
        if (Number(pr.value) > 0 && ['todo', 'backlog'].includes(st.value)) st.value = 'progress';
        if (Number(pr.value) >= 100) st.value = 'done';
        mark();
      });
      pr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveRow(cell.closest('tr'));
        }
      });
    }

    /** Perubahan activity di baris (null bila tidak berubah). */
    function actChange(tr) {
      const ctl = tr.querySelector('[data-aid]');
      if (!ctl) return null;
      const a = activities.get(ctl.dataset.aid);
      if (!a) return null;
      const status = ctl.querySelector('[data-act-status]').value;
      const progress = Math.max(0, Math.min(100, Math.round(Number(ctl.querySelector('[data-act-progress]').value) || 0)));
      return status !== a.status || progress !== (Number(a.progress) || 0) ? { a, status, progress } : null;
    }

    /** Field yang berubah di satu baris: status, PIC MLPT, PIC Bank. */
    function changes(tr, p) {
      const now = {
        status: tr.querySelector('[data-status]').value,
        picMlpt: tr.querySelector('[data-pic]').value.trim(),
        picBank: tr.querySelector('[data-pic-bank]').value.trim(),
      };
      return Object.keys(now).filter((k) => String(p[k] || '') !== now[k]).map((k) => [k, now[k]]);
    }

    /** Simpan satu baris: status / PIC MLPT / PIC Bank (bila berubah) + catatan update. */
    async function saveRow(tr) {
      const p = projects.get(tr.dataset.pid);
      const note = tr.querySelector('[data-note]').value.trim();
      const changed = changes(tr, p);
      const act = actChange(tr);
      if (!note && !changed.length && !act) return false;
      const flag = tr.querySelector('[data-flag]');
      flag.innerHTML = '<span class="muted small">menyimpan…</span>';
      try {
        // perubahan field tercatat otomatis di History (sebelum → sesudah)
        if (changed.length) await projects.save(p.id, { ...p, ...Object.fromEntries(changed) });
        if (act) {
          // update activity / step: tanggal aktual memakai tanggal meeting
          const { a, status, progress: pct } = act;
          const data = { ...a, status, progress: status === 'done' ? 100 : pct };
          if (!['todo', 'backlog'].includes(status) && !a.actualStart) data.actualStart = f.date;
          if (status === 'done' && !a.actualEnd) data.actualEnd = f.date;
          await activities.save(a.id, data); // Done → step berikutnya otomatis naik ke To Do
          await projects.logActivityChange(p.id, `Activity ${actLabel(a)}`, actText(a), actText(activities.get(a.id)));
        }
        if (note) await projects.addNote(p.id, note, { date: f.date });
        tr.querySelector('[data-note]').value = '';
        tr.querySelector('[data-note]').style.height = '';
        tr.classList.remove('is-dirty');
        const fresh = projects.get(p.id);
        tr.querySelector('[data-last]').innerHTML = lastCell(fresh);
        if (act) {
          const cell = tr.querySelector('[data-act-cell]');
          cell.innerHTML = actCell(fresh); // tampilkan step berikutnya bila step selesai
          bindAct(cell);
        }
        if (note || updatedOn(p.id, f.date)) {
          tr.classList.add('is-done');
          flag.innerHTML = badge('✓ diupdate', 'green');
        } else {
          flag.innerHTML = badge('✓ tersimpan', 'blue');
        }
        progress();
        return true;
      } catch (err) {
        flag.innerHTML = badge('gagal', 'red');
        toast(`${p.code}: ${err.message}`, 'error');
        return false;
      }
    }

    /**
     * Pop-up detail update satu project (teks lengkap, tidak terpotong) + navigasi
     * Sebelumnya / Berikutnya mengikuti urutan baris di tabel. Update baru bisa diisi di sini.
     */
    function peek(pid) {
      const ids = rows.map((p) => p.id);
      let i = Math.max(0, ids.indexOf(pid));
      const modal = openModal({ title: 'Update project', wide: true, body: '<div data-peek-body></div>' });
      const box = modal.el.querySelector('[data-peek-body]');
      const head = modal.el.querySelector('.modal__head h2');
      const rowOf = (id) => body.querySelector(`tr[data-pid="${CSS.escape(id)}"]`);

      const entry = (h) => {
        const ch = (h.changes || []).map((c) => `<div class="small muted">${esc(c.label || c.field)}: ${esc(c.from ?? '-')} → <b>${esc(c.to ?? '-')}</b></div>`).join('');
        return `<li class="peek-item ${h.action === 'note' ? 'is-note' : ''}">
          <div class="small muted">${dateTimeLabel(h.createdAt)} · ${esc(h.byEmail || '-')}${h.action === 'create' ? ' · dibuat' : ''}</div>
          ${h.note ? `<div class="peek-note">${esc(h.note)}</div>` : ''}${ch}</li>`;
      };

      const show = () => {
        const p = projects.get(ids[i]);
        const tr = rowOf(p.id);
        const a = currentActivity(p);
        const hist = projects.history(p.id).filter((h) => h.note || (h.changes || []).length);
        head.textContent = `${p.jiraNo || p.code} — ${p.title || p.outstanding || ''}`;
        box.innerHTML = `
          <div class="peek-meta small">
            ${badge(p.status || '-', master.statusOf(p.status).tone)}
            <span>🏦 ${esc(clients.nameOf(p.clientId))}</span><span>${esc(p.type || '-')}</span>
            <span>👤 ${esc(p.picMlpt || '-')}</span>
            <span>🏦👤 PIC Bank: ${esc(p.picBank || '-')}</span>
            ${p.target ? `<span>🎯 ${dateLabel(p.target)}</span>` : ''}
            ${a ? `<span>▶ ${esc(actLabel(a))} · ${esc(actText(a))}</span>` : ''}
            <a class="ml-auto" href="#/project/detail?id=${esc(p.id)}&tab=history" target="_blank" rel="noopener">Buka project ↗</a>
          </div>
          <label class="field"><span>Update ${dateLabel(f.date)}</span>
            <textarea class="input" rows="2" data-peek-note placeholder="Ketik update… (Enter = simpan & berikutnya, Shift+Enter = baris baru)">${esc(tr?.querySelector('[data-note]')?.value || '')}</textarea></label>
          <h4 class="peek-title">🕘 Semua update <span class="muted small">(${hist.length})</span></h4>
          <ul class="peek-list">${hist.map(entry).join('') || '<li class="muted small">Belum ada update</li>'}</ul>
          <div class="form-actions peek-nav">
            <button class="btn btn--ghost" data-prev ${i === 0 ? 'disabled' : ''}>‹ Sebelumnya</button>
            <span class="small muted">${i + 1} / ${ids.length}</span>
            <button class="btn btn--ghost" data-next ${i === ids.length - 1 ? 'disabled' : ''}>Berikutnya ›</button>
            <button class="btn btn--primary ml-auto" data-peek-save>💾 Simpan update</button>
          </div>`;
        const ta = box.querySelector('[data-peek-note]');
        // isi pop-up ikut ke kolom update di tabel (tidak hilang saat pindah project)
        ta.addEventListener('input', () => {
          const t = tr?.querySelector('[data-note]');
          if (!t) return;
          t.value = ta.value;
          t.dispatchEvent(new Event('input'));
        });
        const save = async () => {
          if (!tr || !ta.value.trim()) return false;
          const ok = await saveRow(tr);
          if (ok) toast('Update disimpan');
          return ok;
        };
        ta.addEventListener('keydown', async (e) => {
          if (e.key !== 'Enter' || e.shiftKey) return;
          e.preventDefault();
          if (await save()) go(1, true);
        });
        box.querySelector('[data-peek-save]').onclick = async () => (await save()) && show();
        box.querySelector('[data-prev]').onclick = () => go(-1);
        box.querySelector('[data-next]').onclick = () => go(1);
      };
      const go = (d, refresh = false) => {
        if (i + d < 0 || i + d >= ids.length) return refresh && show();
        i += d;
        show();
        box.querySelector('[data-peek-note]').focus();
      };
      // ← / → untuk pindah (selama tidak sedang mengetik)
      const onKey = (e) => {
        if (!document.body.contains(modal.el)) return document.removeEventListener('keydown', onKey);
        if (['TEXTAREA', 'INPUT', 'SELECT'].includes(document.activeElement?.tagName)) return;
        if (e.key === 'ArrowLeft') go(-1);
        if (e.key === 'ArrowRight') go(1);
      };
      document.addEventListener('keydown', onKey);
      show();
    }

    el.querySelector('[data-save-all]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const dirty = [...body.querySelectorAll('tr.is-dirty')];
      if (!dirty.length) return toast('Tidak ada perubahan');
      btn.disabled = true;
      let ok = 0;
      for (const tr of dirty) if (await saveRow(tr)) ok++;
      btn.disabled = false;
      toast(`${ok} project diupdate`);
    });

    // Notulen: semua update di tanggal meeting, dikelompokkan per client
    el.querySelector('[data-minutes]').addEventListener('click', async () => {
      const list = projects
        .list()
        .map((p) => ({ p, notes: projects.history(p.id).filter((h) => h.action === 'note' && h.createdAt.slice(0, 10) === f.date) }))
        .filter((x) => x.notes.length && (!f.clientId || x.p.clientId === f.clientId));
      if (!list.length) return toast(`Belum ada update tanggal ${dateLabel(f.date)}`, 'error');
      const byClient = {};
      list.forEach((x) => (byClient[clients.nameOf(x.p.clientId)] ||= []).push(x));
      const text =
        `Notulen Weekly Meeting — ${dateLabel(f.date)}\n` +
        Object.entries(byClient)
          .map(([c, xs]) => `\n${c}\n` + xs.map(({ p, notes }) => `- ${p.jiraNo || p.code} ${p.title || ''} [${p.status}] — PIC ${p.picMlpt || '-'}${p.picBank ? ` / PIC Bank ${p.picBank}` : ''}: ${notes.map((n) => n.note).join('; ')}`).join('\n'))
          .join('\n');
      const modal = openModal({
        title: `Notulen ${dateLabel(f.date)} — ${list.length} project`,
        wide: true,
        body: `<textarea class="input minutes-text" rows="16" readonly>${esc(text)}</textarea>
          <div class="form-actions"><button class="btn btn--ghost" data-close-m>Tutup</button><button class="btn btn--primary" data-copy>📋 Salin</button></div>`,
      });
      modal.el.querySelector('[data-close-m]').onclick = modal.close;
      modal.el.querySelector('[data-copy]').onclick = async () => {
        const ta = modal.el.querySelector('textarea');
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          ta.select();
          document.execCommand('copy'); // cadangan bila clipboard API tidak tersedia
        }
        toast('Notulen disalin — tempel di email / chat');
      };
    });

    el.querySelectorAll('[data-f]').forEach((inp) =>
      inp.addEventListener(inp.tagName === 'INPUT' && inp.type !== 'checkbox' && inp.type !== 'date' ? 'input' : 'change', () => {
        const dirty = body.querySelectorAll('tr.is-dirty').length;
        if (dirty && !confirm(`${dirty} baris belum disimpan dan akan hilang. Lanjut?`)) return;
        f[inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.value || (inp.dataset.f === 'date' ? today() : '');
        draw();
      })
    );
    draw();
  },
};
