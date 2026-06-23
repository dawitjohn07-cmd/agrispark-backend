const paypal = require('@paypal/checkout-server-sdk');

function getPayPalEnvironment() {
  const clientId = process.env.PAYPAL_CLIENT_ID || '';
  const secret = process.env.PAYPAL_SECRET || '';
  const mode = String(process.env.PAYPAL_MODE || 'sandbox').toLowerCase();

  if (!clientId || !secret) {
    console.error('[PayPal] Missing PAYPAL_CLIENT_ID or PAYPAL_SECRET', { clientIdPresent: Boolean(clientId), secretPresent: Boolean(secret) });
    throw new Error('PayPal server configuration missing (PAYPAL_CLIENT_ID / PAYPAL_SECRET)');
  }

  if (mode === 'live') {
    return new paypal.core.LiveEnvironment(clientId, secret);
  }

  return new paypal.core.SandboxEnvironment(clientId, secret);
}

function getPayPalClient() {
  return new paypal.core.PayPalHttpClient(getPayPalEnvironment());
}

async function capturePayPalOrder(paypalOrderId) {
  if (!paypalOrderId) {
    throw new Error('PayPal order id is required');
  }

  const mode = String(process.env.PAYPAL_MODE || 'sandbox').toLowerCase();
  console.log('[PayPal] capture request', {
    paypalOrderId,
    mode,
    hasClientId: Boolean(process.env.PAYPAL_CLIENT_ID),
    hasSecret: Boolean(process.env.PAYPAL_SECRET),
  });

  const request = new paypal.orders.OrdersCaptureRequest(paypalOrderId);
  request.requestBody({});

  try {
    const response = await getPayPalClient().execute(request);
    const capture = response?.result?.purchase_units?.[0]?.payments?.captures?.[0] || null;

    console.log('[PayPal] capture response', {
      paypalOrderId,
      statusCode: response?.statusCode,
      captureStatus: capture?.status || null,
      captureId: capture?.id || null,
    });

    if (!capture) {
      console.error('[PayPal] capture response missing capture details', { paypalOrderId, response: response?.result });
      throw new Error('PayPal capture response did not include capture details');
    }

    return {
      paypalOrderId,
      captureId: capture.id,
      status: capture.status,
      capture,
      response: response.result,
    };
  } catch (err) {
    console.error('[PayPal] error executing capture request', { paypalOrderId, errMessage: err?.message, err });
    throw err;
  }
}

async function refundPayPalCapture(captureId, amount) {
  if (!captureId) {
    throw new Error('PayPal capture id is required');
  }

  const request = new paypal.payments.CapturesRefundRequest(captureId);
  const parsedAmount = Number(amount);

  if (Number.isFinite(parsedAmount) && parsedAmount > 0) {
    request.requestBody({
      amount: {
        currency_code: 'USD',
        value: parsedAmount.toFixed(2),
      },
    });
  } else {
    request.requestBody({});
  }

  const response = await getPayPalClient().execute(request);
  const refund = response?.result || null;

  console.log('[PayPal] refund response', {
    captureId,
    statusCode: response?.statusCode,
    refundId: refund?.id || null,
    status: refund?.status || null,
  });

  return {
    captureId,
    refundId: refund?.id || null,
    status: refund?.status || null,
    refund,
    response: response?.result || null,
  };
}

module.exports = {
  capturePayPalOrder,
  refundPayPalCapture,
};