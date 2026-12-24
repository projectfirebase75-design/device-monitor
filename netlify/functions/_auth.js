import admin from 'firebase-admin';

let initialized = false;

function initFirebase() {
  if (initialized || admin.apps.length) {
    initialized = true;
    return;
  }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Kredensial Firebase Admin belum lengkap');
  }
  privateKey = privateKey.replace(/\\n/g, '\n');

  admin.initializeApp({
    credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
  });
  initialized = true;
}

export function getAdminEmails() {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Verifikasi Bearer Firebase ID Token dan pastikan email terdaftar di ADMIN_EMAILS.
 * @returns {{ uid: string, email: string }}
 */
export async function verifyAdminRequest(req) {
  initFirebase();
  const authHeader =
    req.headers?.authorization || req.headers?.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    throw new HttpError(401, 'Token otorisasi tidak ditemukan');
  }
  const idToken = match[1];

  let decoded;
  try {
    decoded = await admin.auth().verifyIdToken(idToken);
  } catch (e) {
    throw new HttpError(401, 'Token tidak valid atau kadaluarsa');
  }

  const email = (decoded.email || '').toLowerCase();
  if (!email) {
    throw new HttpError(403, 'Akun tidak memiliki email');
  }
  const admins = getAdminEmails();
  if (!admins.includes(email)) {
    throw new HttpError(403, 'Email tidak terdaftar sebagai admin');
  }
  return { uid: decoded.uid, email };
}

export function jsonResponse(statusCode, data) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    },
    body: JSON.stringify(data),
  };
}

export function errorResponse(err) {
  if (err instanceof HttpError) {
    return jsonResponse(err.status, { error: err.message });
  }
  console.error('Unexpected error:', err);
  return jsonResponse(500, { error: 'Terjadi kesalahan server' });
}

export function handleOptions() {
  return {
    statusCode: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    },
    body: '',
  };
}

export function parseBody(event) {
  if (!event.body) return {};
  try {
    return JSON.parse(event.body);
  } catch {
    throw new HttpError(400, 'Body JSON tidak valid');
  }
}
