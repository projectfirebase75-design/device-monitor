import { query } from './_db.js';
import {
  verifyAdminRequest,
  jsonResponse,
  errorResponse,
  handleOptions,
} from './_auth.js';

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }
  try {
    await verifyAdminRequest(event);

    const { rows } = await query(`
      SELECT
        d.*,
        (SELECT MAX(created_at) FROM device_images di WHERE di.device_id = d.id) AS latest_image_at
      FROM devices d
      ORDER BY d.created_at DESC
    `);

    const now = Date.now();
    const devices = rows.map((d) => ({
      ...d,
      is_online:
        !!d.last_seen && now - new Date(d.last_seen).getTime() <= 45_000,
      is_expired: !!d.expires_at && new Date(d.expires_at).getTime() < now,
    }));

    return jsonResponse(200, { devices });
  } catch (err) {
    return errorResponse(err);
  }
};
