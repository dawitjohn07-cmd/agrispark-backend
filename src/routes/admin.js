const express = require('express');

const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/adminController');

const router = express.Router();

router.get('/users', auth, asyncHandler(controller.listAdminUsers));
router.put('/users/:id', auth, asyncHandler(controller.updateAdminUser));
router.delete('/users/:id', auth, asyncHandler(controller.deleteAdminUser));

router.get('/products', auth, asyncHandler(controller.listAdminProducts));
router.put('/products/:id', auth, asyncHandler(controller.updateAdminProduct));

router.get('/orders', auth, asyncHandler(controller.listAdminOrders));
router.get('/disputes', auth, asyncHandler(controller.listAdminDisputes));
router.get('/logs', auth, asyncHandler(controller.listAdminLogs));

module.exports = router;
