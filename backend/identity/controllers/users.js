const bcrypt = require('bcryptjs');
const userService = require('../services/userService');
const { writeAudit } = require('../shared/audit');
const { clientIp } = require('../shared/http');
const { sendError, checkText, checkPassword } = require('./validate');

// GET /api/users/me  -> 200 my profile
// The id comes from the login token (req.user), never from the URL, so nobody can read another profile.
async function getMe(req, res, next) {
  try {
    const user = await userService.findById(req.user.id);
    if (!user) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
    }
    res.status(200).json(userService.publicUser(user));
  } catch (error) {
    next(error);
  }
}

// PATCH /api/users/me  { name }  and/or  { currentPassword, newPassword }  -> 200 my updated profile
// Only name and password can change here. Role, status and email are ignored if sent.
async function updateMe(req, res, next) {
  try {
    const { name, currentPassword, newPassword } = req.body || {};
    const changes = {};

    if (name === undefined && newPassword === undefined) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Send a new name and/or a new password.');
    }

    if (name !== undefined) {
      const problem = checkText(name, 'Name', 2, 60);
      if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);
      changes.name = name.trim();
    }

    const user = await userService.findById(req.user.id);
    if (!user) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
    }

    if (newPassword !== undefined) {
      const problem = checkPassword(newPassword, 'New password');
      if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);

      // The current password must be correct, so a stolen open session cannot take over the account
      if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
        await writeAudit({ action: 'PASSWORD_CHANGE_FAILED', actorId: user.id, targetType: 'user', targetId: user.id, ip: clientIp(req) });
        return sendError(res, 400, 'WRONG_PASSWORD', 'Current password is incorrect.');
      }
      changes.passwordHash = await bcrypt.hash(newPassword, 10);
    }

    const updated = await userService.updateUser(user.id, changes);
    await writeAudit({
      action: changes.passwordHash ? 'PASSWORD_CHANGED' : 'PROFILE_UPDATED',
      actorId: user.id, targetType: 'user', targetId: user.id, ip: clientIp(req)
    });
    res.status(200).json(userService.publicUser(updated));
  } catch (error) {
    next(error);
  }
}

module.exports = { getMe, updateMe };
