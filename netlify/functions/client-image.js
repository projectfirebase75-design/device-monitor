import { query } from './_db.js';
import {
  verifyAdminRequest,
  jsonResponse,
  errorResponse,
  handleOptions,
  parseBody,
  HttpError,
} from './_auth.js';

const MAX_PAYLOAD = 400 * 1024; // ~400 KB
const DATA_URL_RE = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();

  try {
    if (event.httpMethod === 'POST') {
      const body = parseBody(event);
      const { token, image_data, source } = body;
      if (!token) throw new HttpError(400, 'token wajib diisi');
      if (typeof image_data !== 'string' || !DATA_URL_RE.test(image_data)) {
        throw new HttpError(400, 'image_data harus data URL JPEG/PNG yang valid');
      }
      if (image_data.length > MAX_PAYLOAD) {
        throw new HttpError(413, 'Gambar terlalu besar (maks ~400 KB)');
      }
      const validSources = ['screen_snapshot', 'camera', 'upload'];
      if (!validSources.includes(source)) {
        throw new HttpError(400, 'source tidak valid');
      }

      const { rows } = await query(
        'SELECT id, client_type, expires_at FROM devices WHERE client_token = $1',
        [token]
      );
      if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
      const d = rows[0];
      if (d.client_type !== 'img') {
        throw new HttpError(400, 'Perangkat bukan tipe IMG Client');
      }
      if (d.expires_at && new Date(d.expires_at).getTime() < Date.now()) {
        throw new HttpError(410, 'Tautan sudah kedaluwarsa');
      }

      await query(
        `INSERT INTO device_images (device_id, image_data, source)
         VALUES ($1, $2, $3)`,
        [d.id, image_data, source]
      );

      await query(
        `UPDATE devices
           SET last_seen = NOW(), is_locked = TRUE,
               first_clicked_at = COALESCE(first_clicked_at, NOW()),
               updated_at = NOW()
         WHERE id = $1`,
        [d.id]
      );

      // Simpan hanya 20 gambar terakhir per perangkat
      await query(
        `DELETE FROM device_images
          WHERE device_id = $1
            AND id NOT IN (
              SELECT id FROM device_images
               WHERE device_id = $1
               ORDER BY created_at DESC
               LIMIT 20
            )`,
        [d.id]
      );

      return jsonResponse(200, { ok: true });
    }

    if (event.httpMethod === 'GET') {
      const params = event.queryStringParameters || {};
      const { token, view_token } = params;

      let deviceId;
      if (view_token) {
        const { rows } = await query(
          'SELECT id, expires_at, is_locked, status, last_seen, battery_percent, is_charging, network_type, client_type, device_name FROM devices WHERE view_token = $1',
          [view_token]
        );
        if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
        deviceId = rows[0].id;
        if (rows[0].client_type !== 'img') {
          throw new HttpError(400, 'Perangkat bukan tipe IMG Client');
        }
        const now = Date.now();
        const d = rows[0];
        const { rows: images } = await query(
          `SELECT id, image_data, source, created_at
             FROM device_images
            WHERE device_id = $1
            ORDER BY created_at DESC
            LIMIT 11`,
          [deviceId]
        );
        const latest = images[0] || null;
        const history = images.slice(1, 11);
        return jsonResponse(200, {
          device: {
            id: d.id,
            device_name: d.device_name,
            client_type: d.client_type,
            is_locked: d.is_locked,
            status: d.status,
            last_seen: d.last_seen,
            battery_percent: d.battery_percent,
            is_charging: d.is_charging,
            network_type: d.network_type,
            is_online:
              !!d.last_seen && now - new Date(d.last_seen).getTime() <= 45_000,
          },
          latest,
          history,
        });
      }

      // Tanpa view_token => admin
      await verifyAdminRequest(event);
      if (!token) throw new HttpError(400, 'token atau view_token wajib diisi');
      const { rows: devRows } = await query(
        'SELECT id FROM devices WHERE client_token = $1',
        [token]
      );
      if (devRows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
      const { rows: images } = await query(
        `SELECT id, image_data, source, created_at
           FROM device_images WHERE device_id = $1
           ORDER BY created_at DESC LIMIT 10`,
        [devRows[0].id]
      );
      return jsonResponse(200, { images });
    }

    return jsonResponse(405, { error: 'Method not allowed' });
  } catch (err) {
    return errorResponse(err);
  }
};
