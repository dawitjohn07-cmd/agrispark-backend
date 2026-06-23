const express = require('express');
const { body, validationResult } = require('express-validator');

const { auth } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/messagesController');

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

router.get('/', auth, asyncHandler(controller.listMessages));
router.post(
  '/',
  auth,
  validate([
    body('order_id').isString().notEmpty(),
    body('receiver_id').isString().notEmpty(),
    body('message').isString().notEmpty(),
  ]),
  asyncHandler(controller.createMessage)
);

module.exports = router;
