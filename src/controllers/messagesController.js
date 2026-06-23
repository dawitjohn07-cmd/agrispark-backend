const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');

async function listMessages(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  const orderId = (req.query.order_id || '').trim();
  if (!orderId) throw new AppError('order_id query parameter is required', 400);

  const orderResult = await pool.query(
    `SELECT o.id, o.buyer_id, p.farmer_id
     FROM orders o
     JOIN products p ON p.id = o.product_id
     WHERE o.id = $1
     LIMIT 1`,
    [orderId]
  );

  const order = orderResult.rows[0];
  if (!order) throw new AppError('Order not found', 404);

  const isParticipant = req.user.id === order.buyer_id || req.user.id === order.farmer_id || req.user.role === 'admin';
  if (!isParticipant) throw new AppError('Not authorized to view these messages', 403);

  const result = await pool.query(
    `SELECT id, order_id, sender_id, receiver_id, message, created_at
     FROM messages
     WHERE order_id = $1
     ORDER BY created_at ASC`,
    [orderId]
  );

  res.json(result.rows);
}

async function createMessage(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  const { order_id, receiver_id, message } = req.body;

  const orderResult = await pool.query(
    `SELECT o.id, o.buyer_id, p.farmer_id
     FROM orders o
     JOIN products p ON p.id = o.product_id
     WHERE o.id = $1
     LIMIT 1`,
    [order_id]
  );

  const order = orderResult.rows[0];
  if (!order) throw new AppError('Order not found', 404);

  const isBuyer = req.user.id === order.buyer_id;
  const isFarmer = req.user.id === order.farmer_id;

  if (!isBuyer && !isFarmer && req.user.role !== 'admin') {
    throw new AppError('Not authorized to send messages for this order', 403);
  }

  const validReceiver = receiver_id === order.buyer_id || receiver_id === order.farmer_id;
  if (!validReceiver) {
    throw new AppError('Receiver must be the buyer or farmer of the order', 400);
  }

  const result = await pool.query(
    `INSERT INTO messages (order_id, sender_id, receiver_id, message)
     VALUES ($1, $2, $3, $4)
     RETURNING id, order_id, sender_id, receiver_id, message, created_at`,
    [order_id, req.user.id, receiver_id, String(message || '').trim()]
  );

  res.status(201).json(result.rows[0]);
}

module.exports = {
  listMessages,
  createMessage,
};
