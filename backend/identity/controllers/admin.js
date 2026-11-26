const userService = require('../services/userService');
const auditLogService = require('../services/auditLogService');
const { writeAudit } = require('../shared/audit');
const { clientIp } = require('../shared/http');
const { sendError } = require('./validate');

const roles = new Set(['Student', 'Organiser', 'Admin']);
const userStatuses = new Set(['active', 'suspended']);

// GET /api/admin/users?search=  -> 200 list of users (no password hashes)
async function listUsers(req, res, next) {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    if (search.length > 100) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Search text is too long.');
    }
    const users = await userService.listUsers(search);
    res.status(200).json(users.map(userService.publicUser));
  } catch (error) {
    next(error);
  }
}

// PATCH /api/admin/users/:id  { role?, status? }  -> 200 updated user
async function updateUser(req, res, next) {
  try {
    const { role, status } = req.body || {};
    const changes = {};

    if (role === undefined && status === undefined) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Send a new role and/or status.');
    }
    if (role !== undefined) {
      if (!roles.has(role)) return sendError(res, 400, 'VALIDATION_ERROR', 'Role must be Student, Organiser or Admin.');
      changes.role = role;
    }
    if (status !== undefined) {
      if (!userStatuses.has(status)) return sendError(res, 400, 'VALIDATION_ERROR', 'Status must be active or suspended.');
      changes.status = status;
    }

    // Business rule: an admin cannot change or suspend their own account (so the last admin cannot lock everyone out)
    if (req.params.id === req.user.id) {
      return sendError(res, 403, 'CANNOT_CHANGE_SELF', 'You cannot change your own role or status.');
    }

    const updated = await userService.updateUser(req.params.id, changes);
    if (!updated) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
    }

    await writeAudit({
      action: 'USER_UPDATED_BY_ADMIN',
      actorId: req.user.id, targetType: 'user', targetId: updated.id,
      ip: clientIp(req), details: changes
    });
    res.status(200).json(userService.publicUser(updated));
  } catch (error) {
    next(error);
  }
}

// GET /api/admin/audit-logs?action=LOGIN_FAILED&from=2026-11-26  -> 200 newest first (max 200)
async function listAuditLogs(req, res, next) {
  try {
    const { action, from } = req.query;
    if (action !== undefined && !/^[A-Z_]{3,40}$/.test(action)) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Action must look like LOGIN_FAILED.');
    }
    if (from !== undefined && Number.isNaN(Date.parse(from))) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'From must be a date, e.g. 2026-11-26.');
    }
    const entries = await auditLogService.listEntries({
      action,
      from: from ? new Date(from).toISOString() : undefined
    });
    res.status(200).json(entries);
  } catch (error) {
    next(error);
  }
}

module.exports = { listUsers, updateUser, listAuditLogs };
