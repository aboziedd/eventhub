// S3 routes. Every one needs a login; the role is checked by requireRole.
const express = require('express');
const { requireAuth, requireRole } = require('../shared/auth');
const { rateLimit } = require('../services/rateLimitService');
const controller = require('../controllers/registrations');

const router = express.Router();

// Students
router.post('/events/:id/registrations',
  requireAuth, requireRole('Student'), rateLimit('register', 10, 60), controller.register);
router.get('/registrations/me', requireAuth, requireRole('Student'), controller.myTickets);
router.delete('/registrations/:id', requireAuth, requireRole('Student'), controller.cancel);

// Organisers (own events only - checked in the controller) and Admins
router.get('/events/:id/registrations',
  requireAuth, requireRole('Organiser', 'Admin'), controller.attendees);
router.post('/checkin',
  requireAuth, requireRole('Organiser', 'Admin'), rateLimit('checkin', 30, 60), controller.checkIn);

module.exports = router;
