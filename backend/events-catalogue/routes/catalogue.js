// S2b routes. Browsing is public on purpose: a student must be able to see what is on
// before signing up. Writing a poster needs a login and the right role.
const express = require('express');
const { requireAuth, requireRole } = require('../shared/auth');
const controller = require('../controllers/catalogue');

const router = express.Router();

// Public
router.get('/events', controller.list);
router.get('/events/:id', controller.detail);
router.get('/events/:id/poster', controller.posterLink);
router.get('/categories', controller.categories);

// Organiser who owns the event, or Admin (ownership checked in the controller)
router.post('/events/:id/poster',
  requireAuth, requireRole('Organiser', 'Admin'), controller.uploadPoster);

module.exports = router;
