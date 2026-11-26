const express = require('express');
const userController = require('../controllers/users');
const { requireAuth } = require('../shared/auth');

const router = express.Router();

router.get('/me', requireAuth, userController.getMe);
router.patch('/me', requireAuth, userController.updateMe);

module.exports = router;
