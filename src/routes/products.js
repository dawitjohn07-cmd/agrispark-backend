const express = require('express');
const { body, validationResult } = require('express-validator');

const { auth } = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/productsController');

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

router.get(
  '/',
  (req, res, next) => {
    const authHeader = req.headers.authorization || req.headers.Authorization;
    if (authHeader) {
      const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
      if (token && token !== 'null' && token !== 'undefined') {
        return auth(req, res, next);
      }
    }
    next();
  },
  asyncHandler(controller.listProducts)
);
router.get('/:id', asyncHandler(controller.getProductById));

router.post(
  '/',
  auth,
  validate([
    body('name').isString().notEmpty(),
    body('category').isString().notEmpty(),
    body('price').isFloat({ gt: 0 }),
    body('quantity').isInt({ min: 0 }),
    body('pricing_type').isString().notEmpty(),
  ]),
  asyncHandler(controller.createProduct)
);

router.put('/:id', auth, asyncHandler(controller.updateProduct));
router.delete('/:id', auth, asyncHandler(controller.deleteProduct));

module.exports = router;
