const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');
const { getTableColumns } = require('../lib/schema');

function normalizeBoolean(value) {
  if (value === true || value === 'true' || value === '1' || value === 1) return true;
  if (value === false || value === 'false' || value === '0' || value === 0) return false;
  return null;
}

async function listProducts(req, res) {
  const search = (req.query.search || '').trim();
  const category = (req.query.category || '').trim();
  const location = (req.query.location || '').trim();
  const mine = normalizeBoolean(req.query.mine);

  const values = [];
  const where = [];

  const baseSelect = `
    SELECT
      p.id,
      p.farmer_id,
      p.name,
      p.category,
      p.quantity,
      p.price,
      p.pricing_type,
      p.description,
      p.image_url,
      p.location,
      p.is_deleted,
      p.is_under_review,
      p.created_at,
      p.created_at AS updated_at,
      u.full_name AS farmer_name,
      u.location AS farmer_location,
      u.is_active AS farmer_is_active,
      COALESCE(r.avg_stars, 0) AS farmer_rating_average,
      COALESCE(r.rating_count, 0) AS farmer_rating_count
    FROM products p
    JOIN users u ON u.id = p.farmer_id
    LEFT JOIN (
      SELECT farmer_id, AVG(stars)::float AS avg_stars, COUNT(*)::int AS rating_count
      FROM ratings
      GROUP BY farmer_id
    ) r ON r.farmer_id = p.farmer_id
  `;

  if (mine === true) {
    if (!req.user) {
      throw new AppError('Authentication is required for mine filter', 401);
    }
    values.push(req.user.id);
    where.push(`p.farmer_id = $${values.length}`);
  } else {
    where.push('COALESCE(p.is_deleted, false) = false');
    where.push('COALESCE(p.is_under_review, false) = false');
    where.push('COALESCE(u.is_active, true) = true');
    where.push('p.quantity > 0');
  }

  if (search) {
    values.push(`%${search}%`);
    where.push(`(p.name ILIKE $${values.length} OR COALESCE(p.description, '') ILIKE $${values.length})`);
  }

  if (category) {
    values.push(category);
    where.push(`p.category = $${values.length}`);
  }

  if (location) {
    values.push(`%${location}%`);
    where.push(`(COALESCE(p.location, '') ILIKE $${values.length} OR COALESCE(u.location, '') ILIKE $${values.length})`);
  }

  const query = `${baseSelect}
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY p.created_at DESC`;

  const result = await pool.query(query, values);
  res.json(result.rows);
}

async function getProductById(req, res) {
  const { id } = req.params;

  const result = await pool.query(
    `SELECT
      p.id,
      p.farmer_id,
      p.name,
      p.category,
      p.quantity,
      p.price,
      p.pricing_type,
      p.description,
      p.image_url,
      p.location,
      p.is_deleted,
      p.is_under_review,
      p.created_at,
      p.created_at AS updated_at,
      u.full_name AS farmer_name,
      u.location AS farmer_location,
      u.phone_number AS farmer_phone_number,
      u.is_active AS farmer_is_active,
      COALESCE(r.avg_stars, 0) AS farmer_rating_average,
      COALESCE(r.rating_count, 0) AS farmer_rating_count
    FROM products p
    JOIN users u ON u.id = p.farmer_id
    LEFT JOIN (
      SELECT farmer_id, AVG(stars)::float AS avg_stars, COUNT(*)::int AS rating_count
      FROM ratings
      GROUP BY farmer_id
    ) r ON r.farmer_id = p.farmer_id
    WHERE p.id = $1
      AND COALESCE(p.is_deleted, false) = false
      AND COALESCE(p.is_under_review, false) = false
      AND COALESCE(u.is_active, true) = true
    LIMIT 1`,
    [id]
  );

  if (!result.rows.length) {
    throw new AppError('Product not found', 404);
  }

  res.json(result.rows[0]);
}

async function createProduct(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'farmer') throw new AppError('Only farmers can create products', 403);

  const {
    name,
    category,
    price,
    quantity,
    pricing_type,
    description,
    image_url,
    location,
  } = req.body;

  const result = await pool.query(
    `INSERT INTO products (
      farmer_id, name, category, price, quantity, pricing_type,
      description, image_url, location, is_deleted, is_under_review
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, false)
    RETURNING *`,
    [
      req.user.id,
      String(name).trim(),
      String(category).trim(),
      Number(price),
      Number(quantity),
      String(pricing_type).trim(),
      description ? String(description).trim() : '',
      image_url ? String(image_url).trim() : '',
      location ? String(location).trim() : req.user.location || 'Not specified',
    ]
  );

  res.status(201).json(result.rows[0]);
}

async function updateProduct(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'farmer') throw new AppError('Only farmers can update products', 403);

  const { id } = req.params;

  const ownership = await pool.query('SELECT id, farmer_id FROM products WHERE id = $1 LIMIT 1', [id]);
  if (!ownership.rows.length) throw new AppError('Product not found', 404);
  if (ownership.rows[0].farmer_id !== req.user.id) throw new AppError('You can only update your own products', 403);

  const allowedFields = ['name', 'category', 'price', 'quantity', 'pricing_type', 'description', 'image_url', 'location'];
  const sets = [];
  const values = [];

  allowedFields.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) {
      values.push(req.body[field]);
      sets.push(`${field} = $${values.length}`);
    }
  });

  values.push(false);
  sets.push(`is_deleted = $${values.length}`);

  if (!sets.length) {
    throw new AppError('No fields were provided for update', 400);
  }

  values.push(id);
  const columns = await getTableColumns('products');
  if (columns.has('updated_at')) {
    sets.push('updated_at = NOW()');
  }

  const query = `UPDATE products SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`;
  const result = await pool.query(query, values);

  res.json(result.rows[0]);
}

async function deleteProduct(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'farmer') throw new AppError('Only farmers can delete products', 403);

  const { id } = req.params;

  const result = await pool.query(
    'DELETE FROM products WHERE id = $1 AND farmer_id = $2 RETURNING id',
    [id, req.user.id]
  );

  if (!result.rows.length) {
    throw new AppError('Product not found or not owned by current user', 404);
  }

  res.json({ success: true });
}

module.exports = {
  listProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
};
