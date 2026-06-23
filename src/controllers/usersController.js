const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');

async function getProfile(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  const result = await pool.query(
    `SELECT id, email, role, full_name, phone_number, location, farm_name, avatar_url, cover_url, is_active, created_at
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [req.user.id]
  );

  if (!result.rows.length) throw new AppError('Profile not found', 404);
  res.json(result.rows[0]);
}

async function updateProfile(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  const allowed = ['full_name', 'phone_number', 'location', 'farm_name', 'avatar_url', 'cover_url'];
  const sets = [];
  const values = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(req.body, key)) {
      values.push(req.body[key]);
      sets.push(`${key} = $${values.length}`);
    }
  }

  if (!sets.length) throw new AppError('No updatable fields were provided', 400);

  values.push(req.user.id);
  const result = await pool.query(
    `UPDATE users
     SET ${sets.join(', ')}
     WHERE id = $${values.length}
     RETURNING id, email, role, full_name, phone_number, location, farm_name, avatar_url, cover_url, is_active, created_at`,
    values
  );

  if (!result.rows.length) throw new AppError('Profile not found', 404);
  res.json(result.rows[0]);
}

module.exports = {
  getProfile,
  updateProfile,
};
