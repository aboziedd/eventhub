const requestService = require('../services/organiserRequestService');
const userService = require('../services/userService');
const { writeAudit } = require('../shared/audit');
const { clientIp } = require('../shared/http');
const { sendError, checkText } = require('./validate');

const decisions = new Set(['approved', 'rejected']);
const statuses = new Set(['pending', 'approved', 'rejected']);

// POST /api/organiser-requests  { clubName, reason }  -> 201   (Students only, see routes)
async function createRequest(req, res, next) {
  try {
    const { clubName, reason } = req.body || {};
    const problem = checkText(clubName, 'Club name', 2, 80) || checkText(reason, 'Reason', 10, 500);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    // Business rule: only one pending request at a time
    const mine = await requestService.findByUser(req.user.id);
    if (mine.some((r) => r.status === 'pending')) {
      return sendError(res, 409, 'REQUEST_PENDING', 'You already have a request waiting for a decision.');
    }

    const request = await requestService.createRequest({
      userId: req.user.id,                 // from the token, never from the body
      userName: req.user.name,
      clubName: clubName.trim(),
      reason: reason.trim()
    });

    await writeAudit({ action: 'ORGANISER_REQUESTED', actorId: req.user.id, targetType: 'organiser-request', targetId: request.id, ip: clientIp(req) });
    res.status(201).json(request);
  } catch (error) {
    next(error);
  }
}

// GET /api/organiser-requests/me  -> 200 my requests (so a student can see the decision)
async function myRequests(req, res, next) {
  try {
    res.status(200).json(await requestService.findByUser(req.user.id));
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/organiser-requests?status=pending  -> 200 list   (Admin)
async function listRequests(req, res, next) {
  try {
    const { status } = req.query;
    if (status !== undefined && !statuses.has(status)) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Status must be pending, approved or rejected.');
    }
    res.status(200).json(await requestService.listRequests(status));
  } catch (error) {
    next(error);
  }
}

// PATCH /api/admin/organiser-requests/:id  { decision: "approved" | "rejected" }  -> 200   (Admin)
// Approving also changes the student's role to Organiser.
async function decideRequest(req, res, next) {
  try {
    const { decision } = req.body || {};
    if (!decisions.has(decision)) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Decision must be approved or rejected.');
    }

    const request = await requestService.findById(req.params.id);
    if (!request) {
      return sendError(res, 404, 'REQUEST_NOT_FOUND', 'Organiser request not found.');
    }

    const decided = await requestService.decide(request.id, decision, req.user.id);
    if (!decided) {
      return sendError(res, 409, 'ALREADY_DECIDED', 'This request has already been decided.');
    }

    if (decision === 'approved') {
      const user = await userService.findById(request.userId);
      // Only promote Students: never downgrade an Admin by mistake
      if (user && user.role === 'Student') {
        await userService.updateUser(user.id, { role: 'Organiser' });
      }
    }

    await writeAudit({
      action: decision === 'approved' ? 'ORGANISER_APPROVED' : 'ORGANISER_REJECTED',
      actorId: req.user.id, targetType: 'user', targetId: request.userId,
      ip: clientIp(req), details: { requestId: request.id }
    });
    res.status(200).json(decided);
  } catch (error) {
    next(error);
  }
}

module.exports = { createRequest, myRequests, listRequests, decideRequest };
