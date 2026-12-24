import crypto from 'crypto';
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
    const admin = await verifyAdminRequest(event);
    const body = parseBody(event);
    const { device_name, client_type, duration_minutes } = body;

    if (!device_name || typeof device_name !== 'string' || device_name.trim().length < 2) {
      throw new HttpError(400, 'Nama perangkat tidak valid');
    }
    if (!['url', 'img'].includes(client_type)) {
      throw new HttpError(400, 'client_type harus "url" atau "img"');
    }
    let expiresAt = null;
    if (duration_minutes !== null && duration_minutes !== undefined) {
      const mins = Number(duration_minutes);
      if (!Number.isFinite(mins) || mins <= 0) {
        throw new HttpError(400, 'duration_minutes tidak valid');
      }
      expiresAt = new Date(Date.now() + mins * 60_000).toISOString();
    }

    const client_token = crypto.randomBytes(24).toString('base64url');
    const view_token = crypto.randomBytes(24).toString('base64url');

    const { rows } = await query(
      `INSERT INTO devices
         (device_name, client_type, client_token, view_token, created_by_email, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [device_name.trim(), client_type, client_token, view_token, admin.email, expiresAt]
    );
    const dev = rows[0];

    const client_url =
      client_type === 'url'
        ? `/client.html?token=${client_token}`
        : `/img-client.html?token=${client_token}`;
    const view_url = `/view.html?token=${view_token}`;

    return jsonResponse(200, {
      device: dev,
      client_url,
      view_url,
    });
  } catch (err) {
    return errorResponse(err);
  }
};
