const userService = require('../services/userService');

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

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

module.exports = { getMe };
