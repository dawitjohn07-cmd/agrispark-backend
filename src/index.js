require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const { errorHandler } = require('./middleware/errorHandler');

const productsRoutes = require('./routes/products');
const ordersRoutes = require('./routes/orders');
const usersRoutes = require('./routes/users');
const farmersRoutes = require('./routes/farmers');
const disputesRoutes = require('./routes/disputes');
const ratingsRoutes = require('./routes/ratings');
const messagesRoutes = require('./routes/messages');
const adminRoutes = require('./routes/admin');
const paymentsRoutes = require('./routes/payments');

const app = express();

/* ---------------- SECURITY + MIDDLEWARE ---------------- */

app.use(helmet());
app.use(morgan('dev'));
app.use(express.json({ limit: '2mb' }));

/* ---------------- CORS (IMPORTANT FIX) ----------------
   Add your Vercel frontend URL in Render ENV:
   FRONTEND_URL = https://your-frontend.vercel.app
------------------------------------------------------ */

app.use(
  cors({
    origin: process.env.FRONTEND_URL || '*',
    credentials: true,
  })
);

/* ---------------- HEALTH CHECK ---------------- */

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'AgriSpark Backend' });
});

/* ---------------- ROUTES ---------------- */

app.use('/api/products', productsRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/farmers', farmersRoutes);
app.use('/api/disputes', disputesRoutes);
app.use('/api/ratings', ratingsRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/payments', paymentsRoutes);

/* ---------------- 404 HANDLER ---------------- */

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

/* ---------------- ERROR HANDLER ---------------- */

app.use(errorHandler);

/* ---------------- START SERVER (FIXED FOR RENDER) ---------------- */

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Backend server running on port ${PORT}`);
});