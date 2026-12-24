import { query } from './_db.js';
import {
  jsonResponse,
  errorResponse,
  handleOptions,
  parseBody,
  HttpError,
} from './_auth.js';

const DEVICE_FIELDS = `
  id, device_name, client_type, status, is_locked,
  last_seen, battery_percent, is_charging, network_type, expires_at
`;

async function getDeviceByToken(token, kind) {
  const col = kind === 'view' ? 'view_token' : 'client_token';
  const { rows } = await query(
    `SELECT ${DEVICE_FIELDS} FROM devices WHERE ${col} = $1`,
    [token]
  );
  if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
  return rows[0];
}

function deviceInfo(d) {
  const now = Date.now();
  return {
    ...d,
    is_online: !!d.last_seen && now - new Date(d.last_seen).getTime() <= 45_000,
    is_expired: !!d.expires_at && new Date(d.expires_at).getTime() < now,
  };
}

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();

  try {
    if (event.httpMethod === 'POST') {
      const body = parseBody(event);
      const { token, role, type, payload } = body;
      if (!token || !role || !type || payload === undefined) {
        throw new HttpError(400, 'token, role, type, payload wajib diisi');
      }
      if (!['sharer', 'viewer'].includes(role)) {
        throw new HttpError(400, 'role tidak valid');
      }
      if (!['offer', 'answer', 'ice'].includes(type)) {
        throw new HttpError(400, 'type tidak valid');
      }
      const d = await getDeviceByToken(token, role === 'sharer' ? 'client' : 'view');
      if (d.is_expired) throw new HttpError(410, 'Tautan sudah kedaluwarsa');
      if (d.status !== 'approved') {
        throw new HttpError(403, 'Sesi belum disetujui atau sudah berakhir');
      }

      await query(
        `INSERT INTO signals (device_id, sender_role, signal_type, payload)
         VALUES ($1, $2, $3, $4)`,
        [d.id, role, type, payload]
      );
      return jsonResponse(200, { ok: true });
    }

    if (event.httpMethod === 'GET') {
      const params = event.queryStringParameters || {};
      const { token, role, after_id } = params;
      if (!token || !role) {
        throw new HttpError(400, 'token dan role wajib diisi');
      }
      if (!['sharer', 'viewer'].includes(role)) {
        throw new HttpError(400, 'role tidak valid');
      }
      const d = await getDeviceByToken(token, role === 'sharer' ? 'client' : 'view');
      const afterId = Number(after_id || 0);

      // Sharer menerima signal dari viewer, dan sebaliknya
      const oppositeRole = role === 'sharer' ? 'viewer' : 'sharer';
      const { rows: signals } = await query(
        `SELECT id, sender_role, signal_type, payload, created_at
           FROM signals
          WHERE device_id = $1 AND sender_role = $2 AND id > $3
          ORDER BY id ASC
          LIMIT 50`,
        [d.id, oppositeRole, afterId]
      );

      return jsonResponse(200, {
        device: deviceInfo(d),
        signals,
        server_time: Date.now(),
      });
    }

    return jsonResponse(405, { error: 'Method not allowed' });
  } catch (err) {
    return errorResponse(err);
  }
};
