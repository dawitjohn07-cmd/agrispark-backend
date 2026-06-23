const express = require('express');

const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/paymentsController');

const router = express.Router();

router.post('/paypal/capture', auth, asyncHandler(controller.capturePaypalPayment));
router.post('/paypal/verify', auth, asyncHandler(controller.capturePaypalPayment));
router.post('/paypal/refund', auth, asyncHandler(controller.refundPaypalPayment));
router.post('/cbe', auth, asyncHandler(controller.cbePayment));

module.exports = router;