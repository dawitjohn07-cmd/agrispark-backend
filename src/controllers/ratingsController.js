const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');

async function getRatingsForFarmer(req, res) {
  const { id } = req.params;

  const rowsResult = await pool.query(
    `SELECT id, order_id, buyer_id, farmer_id, stars, comment, created_at
     FROM ratings
     WHERE farmer_id = $1
     ORDER BY created_at DESC`,
    [id]
  );

  const statsResult = await pool.query(
    `SELECT COALESCE(AVG(stars)::float, 0) AS average_stars, COUNT(*)::int AS total_count
     FROM ratings
     WHERE farmer_id = $1`,
    [id]
  );

  res.json({
    ratings: rowsResult.rows,
    average_stars: statsResult.rows[0]?.average_stars || 0,
    total_count: statsResult.rows[0]?.total_count || 0,
  });
}

async function createRating(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'buyer') throw new AppError('Only buyers can submit ratings', 403);

  const { order_id, farmer_id, stars, comment } = req.body;
  const parsedStars = Number(stars);

  if (!Number.isInteger(parsedStars) || parsedStars < 1 || parsedStars > 5) {
    throw new AppError('Stars must be an integer from 1 to 5', 400);
  }

  const orderResult = await pool.query(
    `SELECT o.id, o.buyer_id, o.status, p.farmer_id
     FROM orders o
     JOIN products p ON p.id = o.product_id
     WHERE o.id = $1
     LIMIT 1`,
    [order_id]
  );

  const order = orderResult.rows[0];
  if (!order) throw new AppError('Order not found', 404);
  if (order.buyer_id !== req.user.id) throw new AppError('You can only rate your own orders', 403);

  const orderStatus = String(order.status || '').toLowerCase();
  if (orderStatus !== 'delivered' && orderStatus !== 'confirmed') {
    throw new AppError('Only confirmed or delivered orders can be rated', 400);
  }

  if (String(order.farmer_id) !== String(farmer_id)) {
    throw new AppError('The provided farmer does not match the order', 400);
  }

  const existing = await pool.query(
    'SELECT id FROM ratings WHERE order_id = $1 LIMIT 1',
    [order_id]
  );

  if (existing.rows.length) {
    throw new AppError('A rating already exists for this order', 409);
  }

  const result = await pool.query(
    `INSERT INTO ratings (order_id, buyer_id, farmer_id, stars, comment)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [order_id, req.user.id, farmer_id, parsedStars, comment ? String(comment).trim() : null]
  );

  res.status(201).json(result.rows[0]);
}

module.exports = {
  getRatingsForFarmer,
  createRating,
};
