const express = require('express');
const controller = require('../controllers/events');
const { requireAuth, requireRole } = require('../shared/auth');

const router = express.Router();

// Every route here needs a login, and the role Organiser or Admin (Students get 403).
// Ownership ("is this MY event?") is checked inside the controller.
router.use(requireAuth, requireRole('Organiser', 'Admin'));

router.get('/mine', controller.myEvents);
router.post('/', controller.createEvent);
router.put('/:id', controller.updateEvent);
router.patch('/:id/status', controller.changeStatus);
router.delete('/:id', controller.deleteEvent);

module.exports = router;
