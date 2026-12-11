/**
 * Gambar timeline (PNG) — Gantt sederhana di canvas untuk dibagikan (email / chat / PPT).
 *
 * timelineImage({ title, subtitle, rows: [{ label, sub, planStart, planEnd, actualStart, actualEnd, progress, status, tone }] })
 *   → Promise<Blob> (image/png)
 */
import { today, addDays, diffDays, parseDate, dateLabel, monthShort } from '../../service/format.service.js';

const TONE = { gray: '#94a3b8', teal: '#14b8a6', blue: '#3b82f6', purple: '#8b5cf6', green: '#22c55e', amber: '#f59e0b', red: '#ef4444' };
const C = { text: '#1e1b4b', muted: '#64748b', line: '#e2e8f0', head: '#f1f5f9', weekend: '#f1f5f9', plan: '#e0e7ff', planLine: '#4f46e5', today: '#ef4444', bg: '#ffffff' };
const FONT = 'Inter, "Segoe UI", Roboto, Arial, sans-serif';

function ellipsis(ctx, text, max) {
  let s = String(text || '');
  if (ctx.measureText(s).width <= max) return s;
  while (s && ctx.measureText(s + '…').width > max) s = s.slice(0, -1);
  return s + '…';
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function timelineImage({ title = '', subtitle = '', rows = [] }) {
  const t = today();
  const dates = rows.flatMap((r) => [r.planStart, r.planEnd, r.actualStart, r.actualEnd || (r.actualStart ? t : '')]).filter(Boolean).sort();
  let from = addDays(dates[0] || t, -2);
  let to = addDays(dates[dates.length - 1] || t, 2);
  const days = diffDays(from, to) + 1;
  // skala: harian (≤ 70 hari) atau mingguan
  const weekly = days > 70;
  const dayW = weekly ? Math.max(6, Math.min(14, 1100 / days)) : Math.max(18, Math.min(34, 1100 / days));

  const scale = 2;
  const labelW = 360;
  const infoW = 190;
  const rowH = 46;
  const headH = 104;
  const axisH = 44;
  const legendH = 44;
  const chartW = Math.round(days * dayW);
  const width = labelW + infoW + chartW + 32;
  const height = headH + axisH + rows.length * rowH + legendH + 16;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, width, height);

  // judul
  ctx.fillStyle = C.text;
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText(ellipsis(ctx, title, width - 48), 24, 40);
  ctx.fillStyle = C.muted;
  ctx.font = `400 13px ${FONT}`;
  ctx.fillText(ellipsis(ctx, subtitle, width - 48), 24, 64);
  ctx.fillText(`Diekspor ${dateLabel(t)}`, 24, 84);

  const x0 = labelW + infoW + 16;
  const y0 = headH;
  const xOf = (iso) => x0 + diffDays(from, iso) * dayW;

  // header kolom
  ctx.fillStyle = C.head;
  ctx.fillRect(16, y0, width - 32, axisH);
  ctx.fillStyle = C.muted;
  ctx.font = `600 12px ${FONT}`;
  ctx.fillText('Step / Activity', 28, y0 + 27);
  ctx.fillText('Rencana · Status', labelW + 8, y0 + 27);

  // sumbu tanggal + akhir pekan
  const bodyTop = y0 + axisH;
  const bodyH = rows.length * rowH;
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const dt = parseDate(d);
    const x = x0 + i * dayW;
    if (!weekly && [0, 6].includes(dt.getDay())) {
      ctx.fillStyle = C.weekend;
      ctx.fillRect(x, bodyTop, dayW, bodyH);
    }
    const first = dt.getDate() === 1 || i === 0;
    if (first) {
      ctx.fillStyle = C.text;
      ctx.font = `700 11px ${FONT}`;
      ctx.fillText(`${monthShort(dt.getMonth())} ${dt.getFullYear()}`, x + 2, y0 + 16);
      ctx.strokeStyle = C.line;
      ctx.beginPath();
      ctx.moveTo(x, y0 + 4);
      ctx.lineTo(x, bodyTop + bodyH);
      ctx.stroke();
    }
    const showDay = weekly ? dt.getDay() === 1 : true;
    if (showDay) {
      ctx.fillStyle = d === t ? C.today : C.muted;
      ctx.font = `${d === t ? 700 : 400} 10px ${FONT}`;
      const s = String(dt.getDate());
      ctx.fillText(s, x + (weekly ? 0 : (dayW - ctx.measureText(s).width) / 2), y0 + 36);
    }
  }

  // baris
  rows.forEach((r, i) => {
    const y = bodyTop + i * rowH;
    ctx.strokeStyle = C.line;
    ctx.beginPath();
    ctx.moveTo(16, y + rowH);
    ctx.lineTo(width - 16, y + rowH);
    ctx.stroke();
    const tone = TONE[r.tone] || TONE.blue;
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.arc(30, y + 18, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.text;
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(ellipsis(ctx, r.label, labelW - 56), 42, y + 22);
    ctx.fillStyle = C.muted;
    ctx.font = `400 11px ${FONT}`;
    ctx.fillText(ellipsis(ctx, r.sub, labelW - 56), 42, y + 38);
    ctx.fillText(ellipsis(ctx, `${dateLabel(r.planStart)} – ${dateLabel(r.planEnd)}`, infoW - 12), labelW + 8, y + 22);
    ctx.fillStyle = tone;
    ctx.font = `600 11px ${FONT}`;
    ctx.fillText(ellipsis(ctx, `${r.status || ''} · ${r.progress || 0}%`, infoW - 12), labelW + 8, y + 38);

    // bar rencana (garis putus-putus)
    if (r.planStart && r.planEnd) {
      const x = xOf(r.planStart);
      const w = Math.max(dayW, xOf(r.planEnd) + dayW - x);
      roundRect(ctx, x + 1, y + 8, w - 2, 12, 4);
      ctx.fillStyle = C.plan;
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = C.planLine;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }
    // bar realtime (isi = progress)
    const aEnd = r.actualEnd || (r.actualStart ? t : '');
    if (r.actualStart && aEnd) {
      const x = xOf(r.actualStart);
      const w = Math.max(dayW, xOf(aEnd) + dayW - x);
      roundRect(ctx, x + 1, y + 25, w - 2, 12, 4);
      ctx.fillStyle = tone + '55';
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = tone;
      ctx.fillRect(x + 1, y + 25, ((w - 2) * Math.min(100, Number(r.progress) || 0)) / 100, 12);
      ctx.restore();
    }
  });

  // garis hari ini
  if (t >= from && t <= to) {
    const x = xOf(t) + dayW / 2;
    ctx.strokeStyle = C.today;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y0 + axisH - 4);
    ctx.lineTo(x, bodyTop + bodyH);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  // legenda
  const ly = bodyTop + bodyH + 26;
  let lx = 24;
  const legend = (draw, text) => {
    draw(lx, ly - 9);
    ctx.fillStyle = C.muted;
    ctx.font = `400 12px ${FONT}`;
    ctx.fillText(text, lx + 34, ly);
    lx += 34 + ctx.measureText(text).width + 28;
  };
  legend((x, y) => {
    roundRect(ctx, x, y, 26, 10, 3);
    ctx.fillStyle = C.plan;
    ctx.fill();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = C.planLine;
    ctx.stroke();
    ctx.setLineDash([]);
  }, 'Timeline Target');
  legend((x, y) => {
    roundRect(ctx, x, y, 26, 10, 3);
    ctx.fillStyle = TONE.blue;
    ctx.fill();
  }, 'Timeline Realtime (isi = progress)');
  legend((x, y) => {
    ctx.fillStyle = C.today;
    ctx.fillRect(x + 12, y - 2, 2, 14);
  }, 'Hari ini');

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
