const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');

async function getFarmerProfile(req, res) {
  const { id } = req.params;

  const farmerResult = await pool.query(
    `SELECT id, email, full_name, role, phone_number, location, farm_name, avatar_url, cover_url, created_at, is_active
     FROM users
     WHERE id = $1 AND role = 'farmer'
     LIMIT 1`,
    [id]
  );

  const farmer = farmerResult.rows[0];
  if (!farmer) throw new AppError('Farmer not found', 404);

  const productsResult = await pool.query(
    `SELECT id, farmer_id, name, category, quantity, price, pricing_type, description, image_url, location, created_at
     FROM products
     WHERE farmer_id = $1
       AND COALESCE(is_deleted, false) = false
       AND COALESCE(is_under_review, false) = false
     ORDER BY created_at DESC`,
    [id]
  );

  const ratingsResult = await pool.query(
    `SELECT
      COALESCE(AVG(stars)::float, 0) AS average,
      COUNT(*)::int AS count
     FROM ratings
     WHERE farmer_id = $1`,
    [id]
  );

  res.json({
    farmer,
    products: productsResult.rows,
    ratings: ratingsResult.rows[0] || { average: 0, count: 0 },
  });
}

module.exports = {
  getFarmerProfile,
};
