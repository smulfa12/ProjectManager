/**
 * Detail Project — Tab Mandays project: rincian komponen & revisi / nego.
 */
import * as projects from '../../service/project.service.js';
import * as master from '../../service/master.service.js';
import { esc, emptyState, toast, attempt, openModal, confirmDialog } from '../../service/ui.service.js';
import { rupiah, number, dateLabel, today } from '../../service/format.service.js';
import * as sdlc from '../../service/sdlc.service.js';
import * as mandays from '../../service/mandays.service.js';
import * as auth from '../../service/auth.service.js';

export function tabMandays(el, p, redraw) {
  if (master.isNoCost(p.type)) {
    el.innerHTML = emptyState('💰', `Tipe ${esc(p.type)} tidak memakai mandays`, 'Durasi timeline PRL menyesuaikan SLA (tab Timeline).');
    return;
  }
  const revs = mandays.revisions(p);
  const cur = mandays.current(p);
  const calc = cur && p.costType ? projects.calculate({ ...p, mandays: cur.total }) : null;
  const cell = (v) => (Number(v) ? number(v) : '<span class="muted">-</span>');
  el.innerHTML = `
    <section class="card">
      <div class="card__head">
        <h3>💰 Mandays berlaku ${cur ? `<span class="badge tone-purple">${esc(cur.label)}</span> <span class="muted small">${dateLabel(cur.date)}</span>` : ''}</h3>
        ${auth.canFinance() ? `<button class="btn btn--primary btn--sm" data-md-add>${cur ? '+ Revisi / Nego mandays' : '+ Isi rincian mandays'}</button>` : '<span class="muted small">🔒 Mandays diubah oleh Admin / PM</span>'}
      </div>
      ${cur
        ? `<div class="table-wrap"><table class="table table--compact">
            <thead><tr><th>Komponen</th><th class="num">Mandays</th><th>Timeline</th></tr></thead>
            <tbody>${mandays.PARTS.map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${cell(cur.md[x.key])}</td><td class="small muted">${x.timeline ? (mandays.daysFromMandays(cur.md[x.key]) ? `durasi ${mandays.daysFromMandays(cur.md[x.key])} hari kerja` : '-') : 'tidak masuk timeline'}</td></tr>`).join('')}</tbody>
            <tfoot><tr><th>Total</th><th class="num">${number(cur.total)} MD</th><th class="small">${calc ? `Price TCV ${rupiah(calc.priceTcv)} · ${esc(p.costType)}` : ''}</th></tr></tfoot>
          </table></div>
          ${cur.note ? `<p class="small">📝 ${esc(cur.note)}</p>` : ''}`
        : `<p class="muted">Belum ada rincian mandays${Number(p.mandays) ? ` — mandays project saat ini <b>${number(p.mandays)} MD</b> (belum dirinci)` : ''}. Rincian: Design & Development, SIT, UAT, Documentation, Live.</p>`}
      <p class="muted small">Total mandays menjadi Mandays project (Price TCV, Revenue & Gross Profit dihitung ulang). Durasi timeline <b>Development, SIT & UAT</b> = mandays komponennya (1 MD = 1 hari kerja).</p>
    </section>
    <section class="card">
      <div class="card__head"><h3>🕘 Riwayat penawaran & revisi nego <span class="muted small">${revs.length} revisi</span></h3></div>
      ${revs.length
        ? `<div class="table-wrap"><table class="table table--compact">
            <thead><tr><th>Revisi</th><th>Tanggal</th>${mandays.PARTS.map((x) => `<th class="num">${esc(x.key === 'dev' ? 'Dev' : x.label)}</th>`).join('')}<th class="num">Total</th><th class="num">Selisih</th><th>Catatan</th><th>Oleh</th><th></th></tr></thead>
            <tbody>${revs
              .map((r, i) => {
                const diff = i ? r.total - revs[i - 1].total : 0;
                return `<tr${i === revs.length - 1 ? ' class="is-current"' : ''}><td><b>${esc(r.label)}</b>${i === revs.length - 1 ? ' <span class="badge tone-green">berlaku</span>' : ''}</td><td>${dateLabel(r.date)}</td>
                  ${mandays.PARTS.map((x) => `<td class="num">${cell(r.md?.[x.key])}</td>`).join('')}
                  <td class="num"><b>${number(r.total)}</b></td>
                  <td class="num ${diff < 0 ? 'text-green' : diff > 0 ? 'text-red' : ''}">${i ? (diff > 0 ? '+' : '') + number(diff) : '-'}</td>
                  <td class="small">${esc(r.note || '')}</td><td class="small muted">${esc(r.byEmail || '')}</td>
                  <td>${auth.canFinance() && (auth.isAdmin() || r.byEmail === auth.currentUser()?.email) ? `<button class="btn btn--icon btn--ghost btn--sm" data-md-del="${esc(r.id)}" title="Hapus revisi">✕</button>` : ''}</td></tr>`;
              })
              .join('')}</tbody>
          </table></div>`
        : '<p class="muted small">Belum ada riwayat.</p>'}
    </section>`;

  const save = (total, note) => projects.setMandays(p.id, total, note);
  const applyTimeline = async () => {
    const fresh = projects.get(p.id);
    if (sdlc.category(fresh) !== 'CR' || !sdlc.stepActivities(fresh.id).length) return;
    if (await confirmDialog('Terapkan durasi Development, SIT & UAT yang baru ke timeline SDLC? (hitung ulang dari realisasi — step yang sudah selesai tidak berubah)', { okText: 'Terapkan' })) {
      await attempt(() => sdlc.generate(projects.get(p.id), { reset: true }), 'Timeline disesuaikan dengan mandays');
    }
  };
  if (el.querySelector('[data-md-add]')) el.querySelector('[data-md-add]').onclick = () => openMandaysForm(p, async (input) => {
    await mandays.addRevision(projects.get(p.id), input, save);
    toast(`Mandays ${input.label} disimpan`);
    await applyTimeline();
    redraw();
  });
  el.querySelectorAll('[data-md-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirmDialog('Hapus revisi mandays ini?', { okText: 'Hapus', danger: true }))) return;
      if (await attempt(() => mandays.removeRevision(projects.get(p.id), b.dataset.mdDel, save).then(() => true), 'Revisi dihapus')) redraw();
    })
  );
}

/** Form revisi mandays (isi awal = revisi berlaku). */
function openMandaysForm(p, onSubmit) {
  const cur = mandays.current(p);
  const modal = openModal({
    title: cur ? 'Revisi / Nego Mandays' : 'Rincian Mandays',
    body: `
      <form class="form" data-form>
        <div class="form-grid">
          <label class="field span-2"><span>Label</span><input class="input" name="label" value="${esc(mandays.nextLabel(p))}" placeholder="Penawaran awal / Revisi 1 / Final nego" required /></label>
          <label class="field span-2"><span>Tanggal</span><input class="input" type="date" name="date" value="${today()}" /></label>
          ${mandays.PARTS.map((x) => `<label class="field span-2"><span>${esc(x.label)}${x.timeline ? ' <small class="muted">· timeline</small>' : ''}</span><input class="input num" type="number" min="0" step="0.5" name="md_${x.key}" value="${esc(cur?.md?.[x.key] || '')}" /></label>`).join('')}
          <div class="field span-2"><span>Total</span><b class="md-total" data-total></b></div>
          <label class="field span-4"><span>Catatan nego</span><textarea class="input" name="note" rows="2" placeholder="mis. Nego turun 5 MD di Development, disetujui PIC Bank"></textarea></label>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
          <button class="btn btn--primary" type="submit">Simpan</button>
        </div>
      </form>`,
  });
  const form = modal.el.querySelector('[data-form]');
  const read = () => Object.fromEntries(mandays.PARTS.map((x) => [x.key, form[`md_${x.key}`].value]));
  const total = () => {
    const t = mandays.totalOf(read());
    form.querySelector('[data-total]').textContent = `${number(t)} MD${cur ? ` (sebelumnya ${number(cur.total)})` : ''}`;
  };
  form.addEventListener('input', total);
  total();
  form.querySelector('[data-cancel]').onclick = modal.close;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await onSubmit({ label: form.label.value, date: form.date.value, note: form.note.value, md: read() });
      modal.close();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

/** Kartu status & riwayat hold project. */
