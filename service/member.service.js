/**
 * Member Service — user / anggota tim dan parameter client yang di-handle.
 * Login Supabase dicocokkan dengan member lewat email.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';

export const list = ({ includeInactive = true } = {}) =>
  store.filter('members', (m) => includeInactive || m.active !== false).sort((a, b) => a.name.localeCompare(b.name));

/**
 * Member yang boleh terlihat oleh user ini: admin → semua;
 * selain admin → dirinya sendiri + member yang meng-handle client yang sama.
 */
export function visible({ includeInactive = false } = {}) {
  const all = list({ includeInactive });
  if (auth.isAdmin()) return all;
  const allowed = new Set(auth.allowedClientIds());
  const me = auth.currentMember();
  return all.filter((m) => m.id === me?.id || (m.role !== 'admin' && (m.clientIds || []).some((c) => allowed.has(c))));
}

export const get = (id) => store.get('members', id);
export const nameOf = (id) => get(id)?.name || 'Belum di-assign';
export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

/** Member yang meng-handle client tertentu. */
export const handlersOf = (clientId) => list({ includeInactive: false }).filter((m) => m.role === 'admin' || (m.clientIds || []).includes(clientId));

export async function save(id, input) {
  const data = {
    name: String(input.name || '').trim(),
    email: String(input.email || '').trim().toLowerCase(),
    team: input.team || '',
    position: String(input.position || '').trim(),
    role: ['admin', 'pm', 'member'].includes(input.role) ? input.role : 'member',
    clientIds: Array.isArray(input.clientIds) ? input.clientIds : [],
    dailyHours: Number(input.dailyHours) || 8,
    reminder: input.reminder !== false,
    active: input.active !== false,
    kpiMenu: Boolean(input.kpiMenu),
  };
  if (!data.name) throw new Error('Nama wajib diisi');
  if (id && isLastAdmin(id) && (data.role !== 'admin' || !data.active)) throw new Error('Ini satu-satunya Admin aktif. Jadikan user lain Admin dulu sebelum mengubah role / menonaktifkan akun ini.');
  if (data.email && store.find('members', (m) => (m.email || '').toLowerCase() === data.email && m.id !== id)) {
    throw new Error('Email sudah dipakai member lain');
  }
  return id ? store.update('members', id, data) : store.add('members', data);
}

/** Satu-satunya admin aktif? (menghapus / menurunkannya membuat tidak ada yang bisa mengatur aplikasi) */
function isLastAdmin(id) {
  const admins = store.filter('members', (m) => m.role === 'admin' && m.active !== false);
  return admins.length === 1 && admins[0].id === id;
}

export async function remove(id) {
  if (isLastAdmin(id)) throw new Error('Ini satu-satunya Admin aktif dan tidak bisa dihapus.');
  if (store.find('activities', (a) => a.memberId === id)) throw new Error('Member masih punya activity. Nonaktifkan saja.');
  return store.remove('members', id);
}

/** Avatar bulat dengan inisial & warna konsisten per nama. */
export function avatar(member, size = 28) {
  const name = member?.name || '?';
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `<span class="avatar" style="--size:${size}px;--hue:${h}" title="${name.replace(/"/g, '&quot;')}">${initials(name)}</span>`;
}
