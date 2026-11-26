const express = require('express');
const adminController = require('../controllers/admin');
const requestController = require('../controllers/organiserRequests');
const { requireAuth, requireRole } = require('../shared/auth');

const router = express.Router();

// Every /api/admin route: logged in (401) AND role Admin (403). Checked here in the backend,
// so hiding the admin page in the frontend is not what protects it.
router.use(requireAuth, requireRole('Admin'));

router.get('/users', adminController.listUsers);
router.patch('/users/:id', adminController.updateUser);
router.get('/organiser-requests', requestController.listRequests);
router.patch('/organiser-requests/:id', requestController.decideRequest);
router.get('/audit-logs', adminController.listAuditLogs);

module.exports = router;
