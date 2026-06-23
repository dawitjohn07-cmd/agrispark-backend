const express = require('express');
const { body, validationResult } = require('express-validator');

const { auth } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/ordersController');

const router = express.Router();

const validate = (rules) => [
  ...rules,
  (req, _res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return next(new AppError('Validation failed', 400, errors.array()));
    }
    return next();
  },
];

router.get('/', auth, asyncHandler(controller.listOrders));
router.get('/:id', auth, asyncHandler(controller.getOrderById));

router.post(
  '/',
  auth,
  validate([
    body('product_id').isString().notEmpty(),
    body('quantity').isInt({ min: 1 }),
  ]),
  asyncHandler(controller.createOrder)
);

router.put(
  '/:id',
  auth,
  validate([
    body('status').optional().isString().notEmpty(),
    body('delivery_status').optional().isString().notEmpty(),
  ]),
  asyncHandler(controller.updateOrder)
);

router.delete('/:id', auth, asyncHandler(controller.deleteOrder));

module.exports = router;
