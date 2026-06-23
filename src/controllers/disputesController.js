const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');

async function getDisputes(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  if (req.user.role === 'buyer') {
    const result = await pool.query(
      `SELECT id, order_id, buyer_id, description, evidence_url, status, resolution_note, refund_type, refund_amount, farmer_response, farmer_evidence_url, farmer_responded_at, created_at
       FROM disputes
       WHERE buyer_id = $1
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    return res.json(result.rows);
  }

  if (req.user.role === 'farmer') {
    // Farmer should see disputes on orders for products they own
    const result = await pool.query(
      `SELECT d.id, d.order_id, d.buyer_id, d.description, d.evidence_url, d.status, d.resolution_note, d.refund_type, d.refund_amount, d.farmer_response, d.farmer_evidence_url, d.farmer_responded_at, d.created_at,
              o.product_id, o.quantity, o.total_price, o.status AS order_status, o.created_at AS order_created_at
       FROM disputes d
       JOIN orders o ON o.id = d.order_id
       JOIN products p ON p.id = o.product_id
       WHERE p.farmer_id = $1
       ORDER BY d.created_at DESC`,
      [req.user.id]
    );
    return res.json(result.rows);
  }

  if (req.user.role === 'admin') {
    const result = await pool.query(
      `SELECT
         d.id,
         d.order_id,
         d.buyer_id,
         d.description,
         d.evidence_url,
         d.status,
         d.resolution_note,
         d.refund_type,
         d.refund_amount,
         d.farmer_response,
         d.farmer_evidence_url,
         d.farmer_responded_at,
         d.created_at,
         o.product_id,
         o.quantity,
         o.total_price,
         o.status AS order_status,
         o.created_at AS order_created_at,
         b.full_name AS buyer_name,
         p.name AS product_name,
         p.farmer_id,
         f.full_name AS farmer_name
       FROM disputes d
       JOIN orders o ON o.id = d.order_id
       JOIN users b ON b.id = d.buyer_id
       JOIN products p ON p.id = o.product_id
       JOIN users f ON f.id = p.farmer_id
       ORDER BY d.created_at DESC`
    );

    return res.json(result.rows);
  }

  throw new AppError('Only authenticated roles can view disputes', 403);
}

async function createDispute(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'buyer') throw new AppError('Only buyers can create disputes', 403);

  const { order_id, description, evidence_url } = req.body;

  const orderResult = await pool.query(
    `SELECT id, buyer_id, status
     FROM orders
     WHERE id = $1
     LIMIT 1`,
    [order_id]
  );

  const order = orderResult.rows[0];
  if (!order) throw new AppError('Order not found', 404);
  if (order.buyer_id !== req.user.id) throw new AppError('You can only dispute your own orders', 403);

  const status = String(order.status || '').toLowerCase();
  if (status !== 'confirmed' && status !== 'delivered') {
    throw new AppError('Disputes are only allowed for confirmed or delivered orders', 400);
  }

  const result = await pool.query(
    `INSERT INTO disputes (order_id, buyer_id, description, evidence_url, status)
     VALUES ($1, $2, $3, $4, 'open')
     RETURNING *`,
    [order_id, req.user.id, String(description).trim(), evidence_url || null]
  );

  res.status(201).json(result.rows[0]);
}

async function getDisputeById(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  const { id } = req.params;

  const result = await pool.query(
    `SELECT d.*, 
            o.product_id, o.quantity, o.total_price, o.status as order_status, o.created_at as order_created_at,
            b.full_name as buyer_name,
            p.name as product_name, p.farmer_id,
            f.full_name as farmer_name
     FROM disputes d
     JOIN orders o ON o.id = d.order_id
     JOIN users b ON b.id = d.buyer_id
     JOIN products p ON p.id = o.product_id
     JOIN users f ON f.id = p.farmer_id
     WHERE d.id = $1
     LIMIT 1`,
    [id]
  );

  const dispute = result.rows[0];
  if (!dispute) throw new AppError('Dispute not found', 404);

  // Authorization check
  if (req.user.role === 'admin') {
    return res.json(dispute);
  }
  if (req.user.role === 'buyer' && dispute.buyer_id === req.user.id) {
    return res.json(dispute);
  }
  if (req.user.role === 'farmer' && dispute.farmer_id === req.user.id) {
    return res.json(dispute);
  }

  throw new AppError('Unauthorized to view this dispute', 403);
}

async function respondToDispute(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'farmer') throw new AppError('Only farmers can respond to disputes', 403);

  const { id } = req.params;
  const { farmer_response, farmer_evidence_url } = req.body;

  if (!farmer_response || !farmer_response.trim()) {
    throw new AppError('Farmer response description is required', 400);
  }

  const disputeResult = await pool.query(
    `SELECT d.id, p.farmer_id
     FROM disputes d
     JOIN orders o ON o.id = d.order_id
     JOIN products p ON p.id = o.product_id
     WHERE d.id = $1
     LIMIT 1`,
    [id]
  );

  const dispute = disputeResult.rows[0];
  if (!dispute) throw new AppError('Dispute not found', 404);
  if (dispute.farmer_id !== req.user.id) {
    throw new AppError('You can only respond to disputes for your own products', 403);
  }

  const result = await pool.query(
    `UPDATE disputes
     SET farmer_response = $1,
         farmer_evidence_url = $2,
         farmer_responded_at = NOW()
     WHERE id = $3
     RETURNING *`,
    [String(farmer_response).trim(), farmer_evidence_url || null, id]
  );

  res.json(result.rows[0]);
}

async function resolveDispute(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'admin') throw new AppError('Only admins can resolve disputes', 403);

  const { id } = req.params;
  const { action, refund_type, refund_amount, resolution_note } = req.body;

  const disputeResult = await pool.query(
    `SELECT id, order_id FROM disputes WHERE id = $1 LIMIT 1`,
    [id]
  );
  const dispute = disputeResult.rows[0];
  if (!dispute) throw new AppError('Dispute not found', 404);

  const nextStatus = action === 'approve_refund' ? 'resolved' : 'dismissed';
  const refundStatus = action === 'approve_refund' ? 'approved' : 'rejected';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Update dispute
    const updatedDispute = await client.query(
      `UPDATE disputes
       SET status = $1,
           resolution_note = $2,
           refund_type = $3,
           refund_amount = $4
       WHERE id = $5
       RETURNING *`,
      [nextStatus, resolution_note || null, refund_type || null, refund_amount || null, id]
    );

    // Update order
    await client.query(
      `UPDATE orders
       SET refund_status = $1,
           refund_note = $2,
           refund_amount = $3
       WHERE id = $4`,
      [refundStatus, resolution_note || null, refund_amount || null, dispute.order_id]
    );

    // Insert admin log
    await client.query(
      `INSERT INTO admin_logs (admin_id, action, target_id)
       VALUES ($1, $2, $3)`,
      [req.user.id, action === 'approve_refund' ? 'resolve_dispute' : 'dismiss_dispute', id]
    );

    await client.query('COMMIT');
    res.json(updatedDispute.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  getDisputes,
  createDispute,
  getDisputeById,
  respondToDispute,
  resolveDispute,
};
