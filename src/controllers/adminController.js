const pool = require('../db/pool');
const { AppError } = require('../middleware/errorHandler');

function ensureAdmin(req) {
  if (!req.user) throw new AppError('Unauthorized', 401);
  if (req.user.role !== 'admin') throw new AppError('Admin access required', 403);
}

function mapById(rows) {
  return new Map((rows || []).map((row) => [row.id, row]));
}

async function listAdminUsers(req, res) {
  ensureAdmin(req);

  const search = (req.query.search || '').trim().toLowerCase();
  const role = (req.query.role || '').trim();
  const status = (req.query.status || '').trim();

  const result = await pool.query(
    `SELECT id, full_name, email, role, is_active, created_at
     FROM users
     WHERE id <> $1
     ORDER BY created_at DESC`,
    [req.user.id]
  );

  let rows = result.rows || [];
  if (search) {
    rows = rows.filter((row) =>
      String(row.full_name || '').toLowerCase().includes(search) ||
      String(row.email || '').toLowerCase().includes(search)
    );
  }
  if (role) rows = rows.filter((row) => row.role === role);
  if (status === 'active') rows = rows.filter((row) => row.is_active !== false);
  if (status === 'inactive') rows = rows.filter((row) => row.is_active === false);

  res.json(rows);
}

async function updateAdminUser(req, res) {
  ensureAdmin(req);

  const { id } = req.params;
  const { is_active } = req.body;

  if (typeof is_active !== 'boolean') {
    throw new AppError('is_active boolean is required', 400);
  }

  const result = await pool.query(
    `UPDATE users
     SET is_active = $1
     WHERE id = $2
     RETURNING id, full_name, email, role, is_active, created_at`,
    [is_active, id]
  );

  const updated = result.rows[0];
  if (!updated) throw new AppError('User not found', 404);

  await pool.query(
    `INSERT INTO admin_logs (admin_id, action, target_id)
     VALUES ($1, $2, $3)`,
    [
      req.user.id,
      is_active ? 'reactivate_user' : 'deactivate_user',
      id,
    ]
  );

  res.json(updated);
}

async function deleteAdminUser(req, res) {
  ensureAdmin(req);
  const { id } = req.params;

  if (id === req.user.id) {
    throw new AppError('Cannot delete your own admin account.', 400);
  }

  let supabaseUrl = process.env.SUPABASE_URL;
  let serviceKey = process.env.SUPABASE_SERVICE_KEY;
  if (supabaseUrl) supabaseUrl = supabaseUrl.replace(/^"|"$/g, '');
  if (serviceKey) serviceKey = serviceKey.replace(/^"|"$/g, '');

  if (supabaseUrl && serviceKey) {
    const url = `${supabaseUrl.replace(/\/$/, '')}/auth/v1/admin/users/${id}`;
    
    // We intentionally ignore 404s, because the user might have already been deleted from Supabase Auth manually,
    // and we still want to clean them up from the local database.
    try {
      const resp = await fetch(url, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${serviceKey}`,
          'apikey': serviceKey
        }
      });
      if (!resp.ok && resp.status !== 404) {
        console.error(`Failed to delete user from Supabase Auth: ${resp.status} ${resp.statusText}`);
        throw new AppError('Failed to fully delete user from authentication provider.', 500);
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      console.error('Error connecting to Supabase Admin API:', err);
      throw new AppError('Error communicating with authentication provider.', 500);
    }
  }

  const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id', [id]);

  res.json({ success: true, message: 'User completely deleted.' });
}

async function listAdminProducts(req, res) {
  ensureAdmin(req);

  const [productsResult, usersResult] = await Promise.all([
    pool.query(`SELECT id, farmer_id, name, category, quantity, price, pricing_type, is_deleted, is_under_review, created_at FROM products ORDER BY created_at DESC`),
    pool.query(`SELECT id, full_name FROM users`),
  ]);

  const products = productsResult.rows || [];
  const users = usersResult.rows || [];

  const usersById = mapById(users);
  const rows = products.map((product) => ({
    ...product,
    farmer_name: usersById.get(product.farmer_id)?.full_name || null,
  }));

  res.json(rows);
}

async function updateAdminProduct(req, res) {
  ensureAdmin(req);

  const { id } = req.params;
  const body = req.body || {};
  const keys = Object.keys(body).filter((key) => key === 'is_deleted' || key === 'is_under_review');

  if (!keys.length) {
    throw new AppError('Only is_deleted or is_under_review can be updated', 400);
  }

  for (const key of keys) {
    if (typeof body[key] !== 'boolean') {
      throw new AppError(`${key} must be a boolean`, 400);
    }
  }

  const sets = [];
  const values = [];
  keys.forEach((key) => {
    values.push(body[key]);
    sets.push(`${key} = $${values.length}`);
  });
  values.push(id);

  const query = `UPDATE products SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`;
  const result = await pool.query(query, values);
  const updated = result.rows[0];

  if (!updated) throw new AppError('Product not found', 404);

  await pool.query(
    `INSERT INTO admin_logs (admin_id, action, target_id)
     VALUES ($1, $2, $3)`,
    [req.user.id, 'update_product_status', id]
  );

  res.json(updated);
}

async function listAdminOrders(req, res) {
  ensureAdmin(req);

  const status = (req.query.status || '').trim();

  const [ordersResult, productsResult, usersResult] = await Promise.all([
    pool.query(`SELECT id, product_id, buyer_id, quantity, total_price, status, delivery_status, payment_method, transaction_reference, created_at FROM orders ORDER BY created_at DESC`),
    pool.query(`SELECT id, name, farmer_id FROM products`),
    pool.query(`SELECT id, full_name FROM users`),
  ]);

  const orders = ordersResult.rows || [];
  const products = productsResult.rows || [];
  const users = usersResult.rows || [];

  const usersById = mapById(users);
  const productsById = mapById(products);

  const rows = orders
    .filter((order) => !status || order.status === status)
    .map((order) => {
      const product = productsById.get(order.product_id) || {};
      return {
        ...order,
        buyer_name: usersById.get(order.buyer_id)?.full_name || null,
        product_name: product.name || null,
        farmer_id: product.farmer_id || null,
        farmer_name: usersById.get(product.farmer_id)?.full_name || null,
      };
    });

  res.json(rows);
}

async function listAdminDisputes(req, res) {
  ensureAdmin(req);

  const [disputesResult, ordersResult, productsResult, usersResult] = await Promise.all([
    pool.query(`SELECT id, order_id, buyer_id, description, evidence_url, status, resolution_note, refund_type, refund_amount, farmer_response, farmer_evidence_url, farmer_responded_at, created_at FROM disputes ORDER BY created_at DESC`),
    pool.query(`SELECT id, product_id, buyer_id, quantity, total_price, status, created_at FROM orders`),
    pool.query(`SELECT id, name, farmer_id FROM products`),
    pool.query(`SELECT id, full_name FROM users`),
  ]);

  const disputes = disputesResult.rows || [];
  const orders = ordersResult.rows || [];
  const products = productsResult.rows || [];
  const users = usersResult.rows || [];

  const usersById = mapById(users);
  const productsById = mapById(products);
  const ordersById = mapById(orders);

  const rows = disputes.map((dispute) => {
    const order = ordersById.get(dispute.order_id) || {};
    const product = productsById.get(order.product_id) || {};

    return {
      ...dispute,
      product_id: order.product_id || null,
      quantity: order.quantity || null,
      total_price: order.total_price || null,
      order_status: order.status || null,
      order_created_at: order.created_at || null,
      order_payment_method: order.payment_method || null,
      order_refund_status: order.refund_status || null,
      order_refund_amount: order.refund_amount ?? null,
      order_refund_note: order.refund_note || null,
      buyer_name: usersById.get(dispute.buyer_id)?.full_name || null,
      product_name: product.name || null,
      farmer_id: product.farmer_id || null,
      farmer_name: usersById.get(product.farmer_id)?.full_name || null,
    };
  });

  res.json(rows);
}

async function listAdminLogs(req, res) {
  ensureAdmin(req);

  const result = await pool.query(
    `SELECT id, admin_id, action, target_id, created_at FROM admin_logs ORDER BY created_at DESC`
  );

  res.json(result.rows || []);
}

module.exports = {
  listAdminUsers,
  updateAdminUser,
  listAdminProducts,
  updateAdminProduct,
  listAdminOrders,
  listAdminDisputes,
  listAdminLogs,
  deleteAdminUser
};
