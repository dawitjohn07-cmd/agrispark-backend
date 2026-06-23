const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { AppError } = require('./errorHandler');

// Verify Supabase access token by calling the Supabase user endpoint.
// Uses the service role key in the `apikey` header to allow server-side verification.
async function verifySupabaseToken(token) {
  let supabaseUrl = process.env.SUPABASE_URL;
  let serviceKey = process.env.SUPABASE_SERVICE_KEY;

  if (supabaseUrl) supabaseUrl = supabaseUrl.replace(/^"|"$/g, '');
  if (serviceKey) serviceKey = serviceKey.replace(/^"|"$/g, '');

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Supabase server configuration missing (SUPABASE_URL / SUPABASE_SERVICE_KEY)');
  }

  const url = `${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`;
  const headers = {
    Authorization: `Bearer ${token}`,
    apikey: serviceKey,
  };

  // Use global fetch (Node 18+) where available
  const fetchFn = typeof fetch === 'function' ? fetch : null;
  if (!fetchFn) throw new Error('Global fetch is not available in this Node runtime');

  const resp = await fetchFn(url, { method: 'GET', headers });
  if (!resp.ok) {
    const text = await resp.text().catch(() => null);
    throw new Error(`Supabase token verification failed: ${resp.status} ${text || ''}`);
  }

  const data = await resp.json().catch(() => null);
  // Returns { id, email, ... } on success
  return data;
}

async function auth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || req.headers.Authorization || '';
    let token = '';
    if (authHeader) {
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        token = authHeader.slice(7).trim();
      } else {
        token = authHeader.trim();
      }
    }

    if (!token || token === 'null' || token === 'undefined') {
      throw new AppError('Missing authorization token', 401);
    }

    // 1) Try verifying as a server-issued JWT (backwards compatible)
    if (process.env.JWT_SECRET) {
      try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        const userId = payload.sub;
        if (userId) {
          const result = await pool.query(
            `SELECT id, email, role, full_name, phone_number, location, farm_name, avatar_url, cover_url, is_active, created_at
             FROM users
             WHERE id = $1
             LIMIT 1`,
            [userId]
          );

          const user = result.rows[0];
          if (!user) throw new AppError('User account not found', 401);
          if (user.is_active === false) throw new AppError('User account is deactivated', 403);

          req.user = user;
          return next();
        }
      } catch (err) {
        // continue to Supabase verification if JWT verify fails
      }
    }

    // 2) Verify token with Supabase (recommended): call /auth/v1/user
    let supaUser;
    try {
      supaUser = await verifySupabaseToken(token);
    } catch (err) {
      throw new AppError('Invalid or expired token', 401);
    }

    const userId = supaUser?.id;
    if (!userId) throw new AppError('Invalid token payload', 401);

    // Fetch user row from our Postgres DB and attach to req
    const result = await pool.query(
      `SELECT id, email, role, full_name, phone_number, location, farm_name, avatar_url, cover_url, is_active, created_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [userId]
    );

    const user = result.rows[0];
    if (!user) {
      throw new AppError('User account not found', 401);
    }

    if (user.is_active === false) {
      throw new AppError('User account is deactivated', 403);
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  auth,
};
