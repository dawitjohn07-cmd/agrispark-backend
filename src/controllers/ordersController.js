const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');
const { getTableColumns } = require('../lib/schema');

const ALLOWED_FARMER_STATUSES = new Set(['confirmed', 'cancelled', 'delivered']);

async function listOrders(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  if (req.user.role === 'buyer') {
    const result = await pool.query(
      `SELECT
        o.*,
        json_build_object(
          'name', p.name,
          'price', p.price,
          'farmer_id', p.farmer_id
        ) AS products
      FROM orders o
      JOIN products p ON p.id = o.product_id
      WHERE o.buyer_id = $1
      ORDER BY o.created_at DESC`,
      [req.user.id]
    );

    return res.json(result.rows);
  }

  if (req.user.role === 'farmer') {
    const result = await pool.query(
      `SELECT
        o.*,
        json_build_object(
          'name', p.name,
          'price', p.price,
          'farmer_id', p.farmer_id
        ) AS products
      FROM orders o
      JOIN products p ON p.id = o.product_id
      WHERE p.farmer_id = $1
        AND COALESCE(o.farmer_hidden, false) = false
      ORDER BY o.created_at DESC`,
      [req.user.id]
    );

    return res.json(result.rows);
  }

  throw new AppError('Unsupported role for listing orders', 403);
}

async function getOrderById(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  const { id } = req.params;

  if (req.user.role === 'buyer') {
    const result = await pool.query(
      `SELECT
        o.*,
        json_build_object(
          'name', p.name,
          'price', p.price,
          'farmer_id', p.farmer_id
        ) AS products
      FROM orders o
      JOIN products p ON p.id = o.product_id
      WHERE o.id = $1
        AND o.buyer_id = $2
      LIMIT 1`,
      [id, req.user.id]
    );

    if (!result.rows.length) throw new AppError('Order not found', 404);
    return res.json(result.rows[0]);
  }

  if (req.user.role === 'farmer') {
    const result = await pool.query(
      `SELECT
        o.*,
        json_build_object(
          'name', p.name,
          'price', p.price,
          'farmer_id', p.farmer_id
        ) AS products
      FROM orders o
      JOIN products p ON p.id = o.product_id
      WHERE o.id = $1
        AND p.farmer_id = $2
      LIMIT 1`,
      [id, req.user.id]
    );

    if (!result.rows.length) throw new AppError('Order not found', 404);
    return res.json(result.rows[0]);
  }

  if (req.user.role === 'admin') {
    const result = await pool.query(
      `SELECT
        o.*,
        json_build_object(
          'name', p.name,
          'price', p.price,
          'farmer_id', p.farmer_id
        ) AS products
      FROM orders o
      JOIN products p ON p.id = o.product_id
      WHERE o.id = $1
      LIMIT 1`,
      [id]
    );

    if (!result.rows.length) throw new AppError('Order not found', 404);
    return res.json(result.rows[0]);
  }

  throw new AppError('Unsupported role for order lookup', 403);
}

async function createOrder(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'buyer') throw new AppError('Only buyers can place orders', 403);

  const { product_id, quantity } = req.body;
  const parsedQuantity = Number(quantity);

  const productResult = await pool.query(
    `SELECT id, price, quantity, is_deleted, is_under_review
     FROM products
     WHERE id = $1
     LIMIT 1`,
    [product_id]
  );

  const product = productResult.rows[0];
  if (!product) throw new AppError('Product not found', 404);
  if (product.is_deleted === true || product.is_under_review === true) throw new AppError('Product is not available', 400);
  if (!Number.isInteger(parsedQuantity) || parsedQuantity <= 0) throw new AppError('Quantity must be a positive integer', 400);
  if (Number(product.quantity) < parsedQuantity) throw new AppError('Not enough stock available', 400);

  const totalPrice = Number(product.price) * parsedQuantity;

  const result = await pool.query(
    `INSERT INTO orders (product_id, buyer_id, quantity, total_price, status, farmer_hidden)
     VALUES ($1, $2, $3, $4, 'pending', false)
     RETURNING *`,
    [product_id, req.user.id, parsedQuantity, totalPrice]
  );

  res.status(201).json(result.rows[0]);
}

async function updateOrder(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  const { id } = req.params;
  const { status, delivery_status } = req.body;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderResult = await client.query(
      `SELECT o.id, o.product_id, o.quantity, o.status, o.buyer_id, p.farmer_id
       FROM orders o
       JOIN products p ON p.id = o.product_id
       WHERE o.id = $1
       FOR UPDATE OF o`,
      [id]
    );

    const order = orderResult.rows[0];
    if (!order) throw new AppError('Order not found', 404);

    const isFarmer = order.farmer_id === req.user.id;
    const isAdmin = req.user.role === 'admin';
    const isBuyer = order.buyer_id === req.user.id;

    if (!isFarmer && !isAdmin && !isBuyer) {
      throw new AppError('Not authorized to update this order', 403);
    }

    const updates = [];
    const values = [];

    if (status !== undefined) {
      const normalizedStatus = String(status || '').trim().toLowerCase();
      
      if (isBuyer && !isFarmer) {
        if (normalizedStatus !== 'delivered') {
          throw new AppError('Buyers can only confirm delivery (set status to delivered)', 403);
        }
      } else if (!isFarmer) {
        throw new AppError('Only farmers can update order status (except buyers confirming delivery)', 403);
      } else {
        if (!ALLOWED_FARMER_STATUSES.has(normalizedStatus)) {
          throw new AppError('Invalid status. Allowed: confirmed, cancelled, delivered', 400);
        }
      }

      if (normalizedStatus === 'confirmed' && order.status !== 'confirmed') {
        const productResult = await client.query(
          'SELECT id, quantity FROM products WHERE id = $1 FOR UPDATE',
          [order.product_id]
        );
        const product = productResult.rows[0];
        if (!product) throw new AppError('Product not found for this order', 404);
        if (Number(product.quantity) < Number(order.quantity)) {
          throw new AppError('Insufficient stock to confirm this order', 400);
        }

        const columns = await getTableColumns('products');
        const updateProductQuery = columns.has('updated_at')
          ? 'UPDATE products SET quantity = quantity - $1, updated_at = NOW() WHERE id = $2'
          : 'UPDATE products SET quantity = quantity - $1 WHERE id = $2';

        await client.query(updateProductQuery, [order.quantity, order.product_id]);
      }

      values.push(normalizedStatus);
      updates.push(`status = $${values.length}`);

      if (normalizedStatus === 'cancelled') {
        values.push(true);
        updates.push(`farmer_hidden = $${values.length}`);
      }
    }

    if (delivery_status !== undefined) {
      if (!isAdmin) {
        throw new AppError('Only admins can update delivery status', 403);
      }
      const normalizedDelivery = String(delivery_status).trim();
      values.push(normalizedDelivery);
      updates.push(`delivery_status = $${values.length}`);
    }

    if (updates.length === 0) {
      throw new AppError('No fields to update', 400);
    }

    values.push(id);
    const query = `UPDATE orders SET ${updates.join(', ')} WHERE id = $${values.length} RETURNING *`;
    const updated = await client.query(query, values);

    await client.query('COMMIT');
    res.json(updated.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function deleteOrder(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'buyer') throw new AppError('Only buyers can delete orders', 403);

  const { id } = req.params;

  const orderResult = await pool.query(
    'SELECT id, status, buyer_id FROM orders WHERE id = $1 LIMIT 1',
    [id]
  );

  const order = orderResult.rows[0];
  if (!order) throw new AppError('Order not found', 404);
  if (order.buyer_id !== req.user.id) throw new AppError('You can only delete your own orders', 403);

  const status = String(order.status || '').toLowerCase();
  if (status !== 'pending' && status !== 'cancelled') {
    throw new AppError('Only pending or cancelled orders can be deleted', 400);
  }

  await pool.query('DELETE FROM orders WHERE id = $1', [id]);
  res.json({ success: true });
}

module.exports = {
  listOrders,
  getOrderById,
  createOrder,
  updateOrder,
  deleteOrder,
};
