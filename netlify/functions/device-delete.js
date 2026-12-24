import { query } from './_db.js';
import {
  verifyAdminRequest,
  jsonResponse,
  errorResponse,
  handleOptions,
  HttpError,
} from './_auth.js';

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();
  if (event.httpMethod !== 'DELETE') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }
  try {
    await verifyAdminRequest(event);
    const id = event.queryStringParameters?.id;
    if (!id) throw new HttpError(400, 'Parameter id wajib diisi');

    const { rows } = await query('SELECT * FROM devices WHERE id = $1', [id]);
    if (rows.length === 0) throw new HttpError(404, 'Perangkat tidak ditemukan');
    if (rows[0].is_locked) {
      throw new HttpError(
        409,
        'Perangkat sudah pernah dibuka/diklik dan tidak dapat dihapus'
      );
    }

    try {
      await query('DELETE FROM devices WHERE id = $1', [id]);
    } catch (e) {
      if (e.message?.includes('tidak dapat dihapus')) {
        throw new HttpError(409, e.message);
      }
      throw e;
    }

    return jsonResponse(200, { ok: true });
  } catch (err) {
    return errorResponse(err);
  }
};
