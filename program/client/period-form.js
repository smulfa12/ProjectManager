/**
 * Form Periode Maintenance (modal) — tambah periode baru / edit periode client:
 * mulai–selesai, PID, grace period free mandays, kuota free mandays, harga & TCV maintenance, catatan.
 */
import * as periodSvc from '../../service/period.service.js';
import * as maintenance from '../../service/maintenance.service.js';
import { esc, openModal, toast, bindMoneyInput, moneyValue } from '../../service/ui.service.js';
import { parseNumber, rupiah, dateLabel, addDays, diffDays } from '../../service/format.service.js';

export function openPeriodForm({ client, periodId = '', onSaved } = {}) {
  const existing = periodId ? periodSvc.periods(client).find((p) => p.id === periodId) : null;
  const p = existing || periodSvc.proposeNext(client);
  const graceDays = p.graceEnd && p.end ? diffDays(p.end, p.graceEnd) : 0;
  const modal = openModal({
    title: existing ? 'Edit Periode Maintenance' : '+ Periode Maintenance Baru',
    wide: true,
    body: `
      <form class="form" data-form>
        ${existing ? '' : '<p class="muted small">Periode sebelumnya tersimpan sebagai riwayat. Tanggal & kuota diusulkan dari periode terakhir — sesuaikan dengan kontrak baru.</p>'}
        <div class="form-grid">
          <label class="field"><span>Mulai periode *</span><input class="input" type="date" name="start" required value="${esc(p.start || '')}" /></label>
          <label class="field"><span>Selesai periode *</span><input class="input" type="date" name="end" required value="${esc(p.end || '')}" /></label>
          <label class="field"><span>Free Mandays (kuota)</span><input class="input num" type="number" min="0" step="0.5" name="freeMandays" value="${esc(p.freeMandays ?? 0)}" /></label>
          <label class="field"><span>Grace period (hari)</span><input class="input num" type="number" min="0" step="1" name="graceDays" value="${esc(graceDays)}" /></label>
          <label class="field"><span>Grace berakhir</span><input class="input" type="date" name="graceEnd" value="${esc(p.graceEnd || '')}" /></label>
          <label class="field"><span>Harga Maintenance / tahun</span><input class="input num" name="maintenancePrice" data-money value="${moneyValue(p.maintenancePrice)}" /></label>
          <label class="field"><span>Nilai Kontrak (TCV)</span><input class="input num" name="maintenanceTcv" data-money value="${moneyValue(p.maintenanceTcv)}" placeholder="otomatis" /></label>
          <label class="field span-2"><span>PID (Project ID kontrak)</span><input class="input" name="pid" value="${esc(p.pid || '')}" placeholder="cth. PID kontrak maintenance" /></label>
          <label class="field span-2"><span>Catatan</span><input class="input" name="note" value="${esc(p.note || '')}" placeholder="cth. Addendum kontrak 2027" /></label>
          <div class="field span-4"><p class="small muted" data-hint></p></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn--ghost" data-cancel>Batal</button>
          <button class="btn btn--primary" type="submit">💾 Simpan periode</button>
        </div>
      </form>`,
  });
  const form = modal.el.querySelector('[data-form]');
  form.querySelectorAll('[data-money]').forEach(bindMoneyInput);
  form.querySelector('[data-cancel]').onclick = modal.close;

  // grace: isi jumlah hari ↔ tanggal berakhir
  const syncGraceDate = () => (form.graceEnd.value = Number(form.graceDays.value) > 0 && form.end.value ? addDays(form.end.value, Number(form.graceDays.value)) : '');
  const syncGraceDays = () => (form.graceDays.value = form.graceEnd.value && form.end.value ? Math.max(0, diffDays(form.end.value, form.graceEnd.value)) : 0);
  form.graceDays.addEventListener('input', () => (syncGraceDate(), hint()));
  form.graceEnd.addEventListener('change', () => (syncGraceDays(), hint()));
  form.end.addEventListener('change', () => (syncGraceDate(), hint()));

  const hint = () => {
    const draft = { contractDate: form.start.value, contractEnd: form.end.value, maintenancePrice: parseNumber(form.maintenancePrice.value), maintenanceTcv: parseNumber(form.maintenanceTcv.value) };
    const s = maintenance.summary(draft);
    form.querySelector('[data-hint]').innerHTML = [
      form.start.value && form.end.value ? `Periode ${dateLabel(form.start.value)} – ${dateLabel(form.end.value)}${s.hasContract ? ` · ${s.months} bulan` : ''}` : '',
      form.graceEnd.value ? `Sisa free mandays masih bisa dipakai s/d <b>${dateLabel(form.graceEnd.value)}</b>, setelah itu <b>hangus</b>` : 'Tanpa grace: sisa free mandays hangus saat periode selesai',
      s.tcv ? `TCV ${rupiah(s.tcv)} · amortisasi ${rupiah(s.monthly)}/bulan` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };
  ['start', 'maintenancePrice', 'maintenanceTcv'].forEach((n) => form[n].addEventListener('input', hint));
  hint();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    const data = { ...v, maintenancePrice: parseNumber(v.maintenancePrice), maintenanceTcv: parseNumber(v.maintenanceTcv) };
    delete data.graceDays;
    try {
      if (existing) await periodSvc.updatePeriod(client.id, existing.id, data);
      else await periodSvc.addPeriod(client.id, data);
      toast(existing ? 'Periode diperbarui' : 'Periode baru ditambahkan');
      modal.close();
      onSaved?.();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
