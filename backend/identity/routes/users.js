const express = require('express');
const userController = require('../controllers/users');
const { requireAuth } = require('../shared/auth');

const router = express.Router();

router.get('/me', requireAuth, userController.getMe);

module.exports = router;
