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
    const { token } = parseBody(event);
    if (!token) throw new HttpError(400, 'token wajib diisi');

    const { rows } = await query(
      `UPDATE devices
         SET is_locked = TRUE,
             first_clicked_at = COALESCE(first_clicked_at, NOW()),
             last_seen = NOW(),
             updated_at = NOW()
       WHERE client_token = $1
       RETURNING *`,
      [token]
    );
    if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');

    const d = rows[0];
    if (d.expires_at && new Date(d.expires_at).getTime() < Date.now()) {
      throw new HttpError(410, 'Tautan sudah kedaluwarsa');
    }

    return jsonResponse(200, {
      device: {
        id: d.id,
        device_name: d.device_name,
        client_type: d.client_type,
        status: d.status,
        is_locked: d.is_locked,
        first_clicked_at: d.first_clicked_at,
        expires_at: d.expires_at,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
};
