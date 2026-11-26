const express = require('express');
const controller = require('../controllers/organiserRequests');
const { requireAuth, requireRole } = require('../shared/auth');

const router = express.Router();

// Only Students can ask to become an Organiser (Organisers and Admins get 403)
router.post('/', requireAuth, requireRole('Student'), controller.createRequest);
router.get('/me', requireAuth, controller.myRequests);

module.exports = router;
