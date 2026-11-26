const express = require('express');
const authController = require('../controllers/auth');
const { requireAuth } = require('../shared/auth');

const router = express.Router();

// Each line: HTTP method + path -> (checks) -> controller function
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/logout', requireAuth, authController.logout);

module.exports = router;
