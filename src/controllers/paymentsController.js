const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');

const PAYPAL_SANDBOX_BASE = 'https://api-m.sandbox.paypal.com';
const PAYPAL_LIVE_BASE = 'https://api-m.paypal.com';

function getPayPalBaseUrl() {
  const mode = String(process.env.PAYPAL_MODE || 'sandbox').toLowerCase();
  return mode === 'live' ? PAYPAL_LIVE_BASE : PAYPAL_SANDBOX_BASE;
}

function getFetch() {
  if (typeof fetch !== 'function') {
    throw new Error('Global fetch is not available in this Node runtime');
  }
  return fetch;
}

async function getPayPalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID || '';
  const secret = process.env.PAYPAL_SECRET || '';

  if (!clientId || !secret) {
    throw new Error('PayPal server configuration missing (PAYPAL_CLIENT_ID / PAYPAL_SECRET)');
  }

  const fetchFn = getFetch();
  const credentials = Buffer.from(`${clientId}:${secret}`).toString('base64');

  const response = await fetchFn(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error_description || payload?.message || 'Failed to get PayPal access token';
    throw new Error(message);
  }

  if (!payload?.access_token) {
    throw new Error('PayPal token response did not include access_token');
  }

  return payload.access_token;
}

async function capturePayPalOrder(paypalOrderId, accessToken) {
  const fetchFn = getFetch();
  const response = await fetchFn(`${getPayPalBaseUrl()}/v2/checkout/orders/${paypalOrderId}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': `capture-${paypalOrderId}`, // idempotency key
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload?.message ||
      payload?.details?.[0]?.description ||
      `PayPal capture failed (${response.status})`;
    const error = new Error(message);
    error.statusCode = response.status;
    error.details = payload;
    throw error;
  }

  // Handle already-captured orders gracefully (DUPLICATE_INVOICE_ID or COMPLETED status)
  const orderStatus = payload?.status;
  const captures = payload?.purchase_units?.[0]?.payments?.captures || [];
  const capture = captures[0] || null;

  if (!capture || !capture.id) {
    // If status is COMPLETED and no captures array, the order was already captured
    if (orderStatus === 'COMPLETED') {
      return {
        paypalOrderId,
        captureId: paypalOrderId, // use order ID as fallback reference
        status: 'COMPLETED',
        alreadyCaptured: true,
        response: payload,
      };
    }
    throw new Error('PayPal capture response did not include capture details');
  }

  return {
    paypalOrderId,
    captureId: capture.id,
    status: capture.status,
    capture,
    response: payload,
  };
}

// POST /api/payments/paypal/capture  (also aliased as /paypal/verify)
async function capturePaypalPayment(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'buyer') throw new AppError('Only buyers can verify PayPal orders', 403);

  const paypalOrderId = String(req.body?.paypal_order_id || '').trim();
  const productId = String(req.body?.product_id || '').trim();
  const quantity = Number(req.body?.quantity);

  if (!paypalOrderId) throw new AppError('paypal_order_id is required', 400);
  if (!productId) throw new AppError('product_id is required', 400);
  if (!Number.isInteger(quantity) || quantity <= 0)
    throw new AppError('quantity must be a positive integer', 400);

  // Look up product
  const productResult = await pool.query(
    `SELECT id, price, quantity, is_deleted, is_under_review FROM products WHERE id = $1 LIMIT 1`,
    [productId]
  );
  const product = productResult.rows[0];
  if (!product) throw new AppError('Product not found', 404);
  if (product.is_deleted === true || product.is_under_review === true)
    throw new AppError('Product is not available', 400);
  if (Number(product.quantity) < quantity)
    throw new AppError('Not enough stock available', 400);

  // Idempotency: check if this PayPal order was already processed
  const existing = await pool.query(
    `SELECT id FROM orders WHERE buyer_id = $1 AND transaction_reference = $2 LIMIT 1`,
    [req.user.id, paypalOrderId]
  );
  if (existing.rows.length) {
    return res.json({ order: existing.rows[0], already_exists: true });
  }

  // Capture the payment server-side using PayPal REST API
  let captureResult;
  try {
    const accessToken = await getPayPalAccessToken();
    captureResult = await capturePayPalOrder(paypalOrderId, accessToken);
  } catch (err) {
    console.error('[PayPal] capture failed:', err.message, err.details || '');
    throw new AppError(err.message || 'Failed to capture PayPal payment', 400);
  }

  const totalPrice = Number(product.price) * quantity;

  // Record the order in our database
  const orderResult = await pool.query(
    `INSERT INTO orders (product_id, buyer_id, quantity, total_price, status, farmer_hidden, payment_method, transaction_reference)
     VALUES ($1, $2, $3, $4, 'pending', false, 'PayPal', $5)
     RETURNING *`,
    [productId, req.user.id, quantity, totalPrice, captureResult.captureId]
  );

  res.json({
    captureId: captureResult.captureId,
    captureStatus: captureResult.status,
    order: orderResult.rows[0],
  });
}

// POST /api/payments/paypal/refund
async function refundPaypalPayment(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);

  const captureId = String(req.body?.capture_id || '').trim();
  const amount = Number(req.body?.amount);

  if (!captureId) throw new AppError('capture_id is required', 400);
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError('amount must be a positive number', 400);

  const orderResult = await pool.query(
    `SELECT id, buyer_id, payment_method, transaction_reference, total_price
     FROM orders WHERE transaction_reference = $1 LIMIT 1`,
    [captureId]
  );
  const order = orderResult.rows[0];
  if (!order) throw new AppError('Order not found for this PayPal capture', 404);
  if (req.user.role !== 'admin' && order.buyer_id !== req.user.id)
    throw new AppError('Unauthorized to refund this payment', 403);
  if (!['paypal', 'PayPal'].includes(String(order.payment_method || '')))
    throw new AppError('Order is not a PayPal payment', 400);

  try {
    const accessToken = await getPayPalAccessToken();
    const fetchFn = getFetch();

    const response = await fetchFn(`${getPayPalBaseUrl()}/v2/payments/captures/${captureId}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'PayPal-Request-Id': `refund-${captureId}`,
      },
      body: JSON.stringify({
        amount: { value: amount.toFixed(2), currency_code: 'USD' },
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(payload?.message || 'Failed to refund PayPal payment');
    }

    await pool.query(
      `UPDATE orders SET status = 'cancelled', refund_status = 'refunded', refund_amount = $1, refund_note = $2
       WHERE id = $3`,
      [amount, 'PayPal refund processed', order.id]
    );

    res.json({
      success: true,
      refundId: payload.id || null,
      status: payload.status || null,
      order_id: order.id,
      refund_amount: amount,
    });
  } catch (error) {
    console.error('[PayPal] refund failed:', error.message);
    throw new AppError(error.message || 'Failed to refund PayPal payment', 400);
  }
}

// POST /api/payments/cbe
async function cbePayment(req, res) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'buyer') throw new AppError('Only buyers can place orders', 403);

  const productId = String(req.body?.product_id || '').trim();
  const quantity = Number(req.body?.quantity);
  const transactionReference = String(req.body?.transaction_reference || '').trim();

  if (!productId) throw new AppError('product_id is required', 400);
  if (!Number.isInteger(quantity) || quantity <= 0)
    throw new AppError('quantity must be a positive integer', 400);
  if (!transactionReference) throw new AppError('transaction_reference is required', 400);

  const productResult = await pool.query(
    `SELECT id, price, quantity, is_deleted, is_under_review FROM products WHERE id = $1 LIMIT 1`,
    [productId]
  );
  const product = productResult.rows[0];
  if (!product) throw new AppError('Product not found', 404);
  if (product.is_deleted === true || product.is_under_review === true)
    throw new AppError('Product is not available', 400);
  if (Number(product.quantity) < quantity) throw new AppError('Not enough stock available', 400);

  const totalPrice = Number(product.price) * quantity;

  const result = await pool.query(
    `INSERT INTO orders (product_id, buyer_id, quantity, total_price, status, farmer_hidden, payment_method, transaction_reference)
     VALUES ($1, $2, $3, $4, 'pending', false, 'Bank Transfer', $5)
     RETURNING *`,
    [productId, req.user.id, quantity, totalPrice, transactionReference]
  );

  res.status(201).json(result.rows[0]);
}

module.exports = {
  capturePaypalPayment,
  refundPaypalPayment,
  cbePayment,
};