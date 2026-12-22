/**
 * Menu — Setting SDLC (khusus Admin)
 * Tahapan (step) SDLC untuk CR dan PRL:
 *   - Umum: berlaku untuk semua client.
 *   - Per client (opsional): client tertentu memakai step sendiri; tanpa itu memakai SDLC umum.
 * Tiap step: nama, durasi (hari kerja), tim penanggung jawab.
 */
import * as sdlc from '../../service/sdlc.service.js';
import * as master from '../../service/master.service.js';
import * as projects from '../../service/project.service.js';
import * as clients from '../../service/client.service.js';
import { esc, pageHeader, options, toast, attempt, confirmDialog } from '../../service/ui.service.js';
import { number } from '../../service/format.service.js';

function row(s = {}) {
  return `
    <tr>
      <td class="sdlc-no"></td>
      <td><input class="input input--sm" data-k="name" value="${esc(s.name || '')}" placeholder="Nama step" /></td>
      <td><input class="input input--sm num" type="number" min="1" step="1" data-k="days" value="${esc(s.days || 1)}" /></td>
      <td><select class="input input--sm" data-k="team">${options(master.teams(), s.team || '', { empty: '-' })}</select></td>
      <td class="center"><input type="checkbox" data-k="workload" ${sdlc.countsWorkload(s) ? 'checked' : ''} title="Activity step ini dihitung di %workload member" /></td>
      <td class="actions nowrap">
        <button type="button" class="btn btn--icon btn--ghost btn--sm" data-mv="-1" title="Naik">↑</button>
        <button type="button" class="btn btn--icon btn--ghost btn--sm" data-mv="1" title="Turun">↓</button>
        <button type="button" class="btn btn--icon btn--ghost btn--sm" data-rm title="Hapus">✕</button>
      </td>
    </tr>`;
}

function card(cat, clientId) {
  const meta = sdlc.CATEGORIES.find((c) => c.key === cat);
  const custom = clientId && sdlc.hasCustom(clientId, cat);
  const code = clientId ? clients.get(clientId)?.code || 'client' : '';
  // client tanpa SDLC khusus: tampilkan step umum (baca saja) + tombol buat khusus
  if (clientId && !custom) {
    const list = sdlc.steps(cat);
    const days = list.reduce((s, x) => s + (Number(x.days) || 0), 0);
    return `
    <section class="card" data-cat="${cat}" data-inherit>
      <div class="card__head"><h3>${meta.icon} Step SDLC ${esc(meta.label)} <span class="badge tone-gray">memakai SDLC umum</span></h3><span class="muted small">${list.length} step · ${number(days)} hari kerja</span></div>
      <ol class="sdlc-inherit">${list.map((s) => `<li><b>${esc(s.name)}</b> <span class="muted small">${s.days} hari kerja${s.team ? ' · ' + esc(s.team) : ''}${sdlc.countsWorkload(s) ? ' · masuk workload' : ''}</span></li>`).join('')}</ol>
      <div class="form-actions">
        <button type="button" class="btn btn--primary btn--sm" data-make>✏️ Buat step khusus ${esc(code)} (salin dari umum)</button>
      </div>
    </section>`;
  }
  return `
    <section class="card" data-cat="${cat}">
      <div class="card__head"><h3>${meta.icon} Step SDLC ${esc(meta.label)}${custom ? ` <span class="badge tone-purple">khusus ${esc(code)}</span>` : ''}</h3><span class="muted small" data-total></span></div>
      <table class="table table--compact sdlc-table">
        <thead><tr><th>#</th><th>Step</th><th class="num">Durasi (hari kerja)</th><th>Tim</th><th class="center" title="Dihitung di %workload member">Masuk workload</th><th></th></tr></thead>
        <tbody>${sdlc.steps(cat, clientId).map(row).join('')}</tbody>
      </table>
      <div class="form-actions">
        <button type="button" class="btn btn--ghost btn--sm mr-auto" data-add>+ Step</button>
        ${custom
          ? '<button type="button" class="btn btn--danger-ghost btn--sm" data-drop>Hapus khusus (pakai SDLC umum)</button>'
          : '<button type="button" class="btn btn--ghost btn--sm" data-default>Kembalikan default</button>'}
        <button type="button" class="btn btn--primary btn--sm" data-save>💾 Simpan ${esc(meta.label)}${custom ? ' ' + esc(code) : ''}</button>
      </div>
    </section>`;
}

export default {
  path: '/sdlc',
  title: 'Setting SDLC',
  autoRefresh: false,
  render(el, params = {}) {
    let clientId = params.client && clients.get(params.client) ? params.client : '';
    const draw = () => {
      const custom = new Set(sdlc.customClientIds());
      const name = clientId ? clients.nameOf(clientId) : '';
      el.innerHTML = `
        ${pageHeader({ title: 'Setting SDLC', subtitle: 'Tahapan SDLC untuk CR dan PRL — umum, atau khusus per client', icon: '🧭',
          actions: `<button class="btn btn--ghost" data-sync-all title="Tambah / sesuaikan step pada project berjalan yang sudah punya timeline SDLC">↻ Sinkron project berjalan${clientId ? ' ' + esc(clients.get(clientId)?.code || '') : ''}</button>` })}
        <div class="card filter-card">
          <div class="row gap-sm wrap">
            <label class="field" style="min-width:320px"><span>Berlaku untuk</span>
              <select class="input" data-scope>
                <option value="">🌐 Umum — semua client</option>
                ${clients.list().map((c) => `<option value="${esc(c.id)}" ${c.id === clientId ? 'selected' : ''}>🏦 ${esc(c.code)} — ${esc(c.name)}${custom.has(c.id) ? ' ★ khusus' : ''}</option>`).join('')}
              </select></label>
            <p class="muted small grow" style="margin:0">${clientId
              ? `Step SDLC untuk <b>${esc(name)}</b>. Kategori yang belum dibuat khusus otomatis memakai SDLC umum.`
              : `SDLC umum dipakai semua client, kecuali client yang punya SDLC khusus${custom.size ? `: <b>${[...custom].map((id) => esc(clients.get(id)?.code || id)).join(', ')}</b>` : ' (belum ada)'}.`}</p>
          </div>
        </div>
        ${card('CR', clientId)}${card('PRL', clientId)}
        <p class="muted small">Kategori: tipe ${esc(master.slaTypes().join(', '))} memakai step <b>PRL</b>, tipe lainnya memakai step <b>CR</b>.
          SDLC khusus client hanya berlaku untuk project client tersebut. Di Detail Project → tab Timeline, tombol <i>Buat timeline SDLC</i> membuat 1 activity per step (berurutan, sesuai durasi hari kerja),
          di-assign ke anggota project dengan tim yang sama (atau PIC MLPT). Perubahan step di sini tidak mengubah jadwal project yang sudah dibuat,
          kecuali lewat <i>Sinkron</i> / <i>Hitung ulang jadwal</i>.</p>`;

      el.querySelector('[data-scope]').onchange = (e) => {
        clientId = e.target.value;
        history.replaceState(null, '', params.url ? params.url(clientId) : `#/sdlc${clientId ? '?client=' + encodeURIComponent(clientId) : ''}`);
        draw();
      };
      const saveList = (cat, list) => (clientId ? sdlc.saveClient(clientId, cat, list) : sdlc.save(cat, list));

      el.querySelectorAll('[data-cat]').forEach((sec) => {
        const cat = sec.dataset.cat;
        if (sec.hasAttribute('data-inherit')) {
          sec.querySelector('[data-make]').onclick = async () => {
            if ((await attempt(() => sdlc.saveClient(clientId, cat, sdlc.steps(cat).map((s) => ({ ...s }))).then(() => true), `Step ${cat} khusus ${clients.get(clientId)?.code || ''} dibuat — silakan ubah lalu Simpan`))) draw();
          };
          return;
        }
        const body = sec.querySelector('tbody');
        const renumber = () => {
          [...body.rows].forEach((tr, i) => (tr.querySelector('.sdlc-no').textContent = i + 1));
          const days = [...body.querySelectorAll('[data-k=days]')].reduce((s, i) => s + (Number(i.value) || 0), 0);
          sec.querySelector('[data-total]').textContent = `${body.rows.length} step · ${number(days)} hari kerja`;
        };
        const bindRow = (tr) => {
          tr.querySelector('[data-rm]').onclick = () => (tr.remove(), renumber());
          tr.querySelectorAll('[data-mv]').forEach(
            (b) =>
              (b.onclick = () => {
                const sib = b.dataset.mv === '-1' ? tr.previousElementSibling : tr.nextElementSibling;
                if (!sib) return;
                b.dataset.mv === '-1' ? body.insertBefore(tr, sib) : body.insertBefore(sib, tr);
                renumber();
              })
          );
          tr.querySelector('[data-k=days]').addEventListener('input', renumber);
        };
        [...body.rows].forEach(bindRow);
        renumber();
        sec.querySelector('[data-add]').onclick = () => {
          body.insertAdjacentHTML('beforeend', row());
          bindRow(body.lastElementChild);
          renumber();
          body.lastElementChild.querySelector('input').focus();
        };
        sec.querySelector('[data-drop]')?.addEventListener('click', async () => {
          if (!(await confirmDialog(`Hapus step ${cat} khusus ${clients.get(clientId)?.code || ''}? Client ini kembali memakai SDLC umum.`, { okText: 'Hapus', danger: true }))) return;
          if ((await attempt(() => sdlc.saveClient(clientId, cat, null).then(() => true), `${clients.get(clientId)?.code || 'Client'} kembali memakai SDLC umum ${cat}`))) draw();
        });
        if (sec.querySelector('[data-default]')) sec.querySelector('[data-default]').onclick = async () => {
          if (!(await confirmDialog(`Kembalikan step ${cat} ke default?`))) return;
          if ((await attempt(() => sdlc.save(cat, sdlc.DEFAULT[cat]).then(() => true), `Step ${cat} dikembalikan ke default`))) draw();
        };
        sec.querySelector('[data-save]').onclick = async () => {
          const list = [...body.rows].map((tr) => ({
            name: tr.querySelector('[data-k=name]').value.trim(),
            days: Math.max(1, Math.round(Number(tr.querySelector('[data-k=days]').value) || 1)),
            team: tr.querySelector('[data-k=team]').value,
            workload: tr.querySelector('[data-k=workload]').checked,
          }));
          if (!list.length || list.some((s) => !s.name)) return toast('Nama step wajib diisi (minimal 1 step)', 'error');
          if (new Set(list.map((s) => s.name.toLowerCase())).size !== list.length) return toast('Nama step tidak boleh sama', 'error');
          if ((await attempt(() => saveList(cat, list).then(() => true), `Step SDLC ${cat}${clientId ? ' ' + (clients.get(clientId)?.code || '') : ''} disimpan`))) draw();
        };
      });

      el.querySelector('[data-sync-all]').onclick = async (e) => {
        const btn = e.currentTarget;
        const targets = projects.list().filter((p) => (!clientId || p.clientId === clientId) && !master.isClosed(p.status) && sdlc.stepActivities(p.id).length);
        if (!targets.length) return toast('Belum ada project berjalan yang punya timeline SDLC');
        if (!(await confirmDialog(`Sinkron step SDLC pada ${targets.length} project berjalan? Step baru ditambahkan, nama step disesuaikan; jadwal yang sudah ada tidak diubah.`))) return;
        btn.disabled = true;
        let c = 0;
        let u = 0;
        for (const p of targets) {
          const r = await attempt(() => sdlc.generate(p));
          if (r) {
            c += r.created;
            u += r.updated;
          }
        }
        btn.disabled = false;
        toast(`Sinkron selesai: ${c} step dibuat, ${u} diperbarui`);
      };
    };
    draw();
  },
};
