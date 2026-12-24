import { query } from './_db.js';
import {
  jsonResponse,
  errorResponse,
  handleOptions,
  parseBody,
  HttpError,
} from './_auth.js';

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }
  try {
    const body = parseBody(event);
    const { token, battery_percent, is_charging, network_type } = body;
    if (!token) throw new HttpError(400, 'token wajib diisi');

    const { rows } = await query(
      `UPDATE devices
         SET last_seen = NOW(),
             battery_percent = COALESCE($2, battery_percent),
             is_charging = COALESCE($3, is_charging),
             network_type = COALESCE($4, network_type),
             updated_at = NOW()
       WHERE client_token = $1
       RETURNING id`,
      [
        token,
        typeof battery_percent === 'number' ? battery_percent : null,
        typeof is_charging === 'boolean' ? is_charging : null,
        network_type || null,
      ]
    );
    if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
    return jsonResponse(200, { ok: true });
  } catch (err) {
    return errorResponse(err);
  }
};
