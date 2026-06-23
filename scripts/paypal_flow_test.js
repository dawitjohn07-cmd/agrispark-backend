require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });
const paypal = require('@paypal/checkout-server-sdk');
const { capturePayPalOrder } = require('../src/lib/paypal');

async function createOrderAndCapture() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const secret = process.env.PAYPAL_SECRET;
  const mode = String(process.env.PAYPAL_MODE || 'sandbox').toLowerCase();

  if (!clientId || !secret) {
    console.error('Missing PAYPAL_CLIENT_ID or PAYPAL_SECRET in backend/.env');
    process.exit(1);
  }

  const env = mode === 'live'
    ? new paypal.core.LiveEnvironment(clientId, secret)
    : new paypal.core.SandboxEnvironment(clientId, secret);

  const client = new paypal.core.PayPalHttpClient(env);

  try {
    console.log('Creating PayPal order (sandbox)');
    const createReq = new paypal.orders.OrdersCreateRequest();
    createReq.prefer('return=representation');
    createReq.requestBody({
      intent: 'CAPTURE',
      purchase_units: [{ amount: { currency_code: 'USD', value: '1.00' } }],
    });

    const createRes = await client.execute(createReq);
    const orderId = createRes.result?.id;
    console.log('Created PayPal order', { orderId, status: createRes.statusCode });

    console.log('Now attempting capture via capturePayPalOrder() helper');
    const capture = await capturePayPalOrder(orderId);
    console.log('Capture result:', capture);
  } catch (err) {
    console.error('PayPal flow test failed:', err && err.message ? err.message : err);
    if (err && err.stack) console.error(err.stack);
    process.exit(1);
  }
}

createOrderAndCapture();
