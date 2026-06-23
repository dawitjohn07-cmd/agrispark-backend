const express = require('express');

const { asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/farmersController');

const router = express.Router();

router.get('/:id', asyncHandler(controller.getFarmerProfile));

module.exports = router;
