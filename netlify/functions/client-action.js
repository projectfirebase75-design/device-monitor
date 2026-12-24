import { query } from './_db.js';
import {
  verifyAdminRequest,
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
    const { token, action, view_token } = body;
    const validActions = ['approved', 'rejected', 'ended'];
    if (!validActions.includes(action)) {
      throw new HttpError(400, 'action harus approved/rejected/ended');
    }

    let deviceId;
    if (token) {
      const { rows } = await query(
        'SELECT id FROM devices WHERE client_token = $1',
        [token]
      );
      if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
      deviceId = rows[0].id;
    } else if (view_token) {
      // Viewer juga bisa mengakhiri sesi (mis. tombol "Akhiri Sesi Layar")
      const { rows } = await query(
        'SELECT id FROM devices WHERE view_token = $1',
        [view_token]
      );
      if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
      deviceId = rows[0].id;
    } else {
      await verifyAdminRequest(event);
      throw new HttpError(400, 'token atau view_token wajib diisi');
    }

    await query(
      `UPDATE devices
         SET status = $1, is_locked = TRUE, last_seen = NOW(), updated_at = NOW()
       WHERE id = $2`,
      [action, deviceId]
    );

    if (action === 'ended' || action === 'rejected') {
      await query('DELETE FROM signals WHERE device_id = $1', [deviceId]);
    }

    return jsonResponse(200, { ok: true, status: action });
  } catch (err) {
    return errorResponse(err);
  }
};
