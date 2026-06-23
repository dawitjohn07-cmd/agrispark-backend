const express = require('express');
const { body, validationResult } = require('express-validator');

const { auth } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/disputesController');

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

router.get('/', auth, asyncHandler(controller.getDisputes));
router.get('/:id', auth, asyncHandler(controller.getDisputeById));

router.post(
  '/',
  auth,
  validate([
    body('order_id').isString().notEmpty(),
    body('description').isString().notEmpty(),
    body('evidence_url').optional({ nullable: true }).isString(),
  ]),
  asyncHandler(controller.createDispute)
);

router.put(
  '/:id/respond',
  auth,
  validate([
    body('farmer_response').isString().notEmpty(),
    body('farmer_evidence_url').optional({ nullable: true }).isString(),
  ]),
  asyncHandler(controller.respondToDispute)
);

router.put(
  '/:id/resolve',
  auth,
  validate([
    body('action').isString().isIn(['approve_refund', 'reject_dispute']),
    body('refund_type').optional({ nullable: true }).isString().isIn(['full', 'partial', 'none']),
    body('refund_amount').optional({ nullable: true }).isNumeric(),
    body('resolution_note').optional({ nullable: true }).isString(),
  ]),
  asyncHandler(controller.resolveDispute)
);

module.exports = router;
