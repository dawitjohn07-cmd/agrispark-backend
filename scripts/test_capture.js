require('dotenv').config();
const { capturePayPalOrder } = require('../src/lib/paypal');

(async () => {
  try {
    console.log('Testing PayPal capture with fake order id...');
    const result = await capturePayPalOrder('FAKE_ORDER_ID_12345');
    console.log('Capture result:', result);
  } catch (err) {
    console.error('Test capture failed:', err && err.message ? err.message : err);
    if (err && err.response) console.error('Err response:', err.response);
    process.exit(1);
  }
})();
