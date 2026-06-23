const express = require('express');
const { body, validationResult } = require('express-validator');

const { auth } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/ratingsController');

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

router.get('/farmer/:id', asyncHandler(controller.getRatingsForFarmer));

router.post(
  '/',
  auth,
  validate([
    body('order_id').isString().notEmpty(),
    body('farmer_id').isString().notEmpty(),
    body('stars').isInt({ min: 1, max: 5 }),
  ]),
  asyncHandler(controller.createRating)
);

module.exports = router;
