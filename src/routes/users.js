const express = require('express');

const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const controller = require('../controllers/usersController');

const router = express.Router();

router.get('/profile', auth, asyncHandler(controller.getProfile));
router.put('/profile', auth, asyncHandler(controller.updateProfile));

module.exports = router;
