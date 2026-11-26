// Authentication and authorization checks used by every Lambda.
//   router.get('/me', requireAuth, controller.me)
//   router.post('/events', requireAuth, requireRole('Organiser'), controller.create)
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('./secrets');
const { writeAudit } = require('./audit');
const { clientIp } = require('./http');

// 401 if the token is missing, forged or expired. Otherwise sets req.user.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [type, token] = header.split(' ');

  if (type !== 'Bearer' || !token) {
    return res.status(401).json({
      error: { code: 'UNAUTHENTICATED', message: 'You must be logged in.' }
    });
  }

  try {
    const secret = await getJwtSecret();
    // verify() checks the signature AND the expiry time
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    req.user = { id: payload.sub, role: payload.role, name: payload.name };
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        error: { code: 'UNAUTHENTICATED', message: 'Your session is invalid or has expired. Please log in again.' }
      });
    }
    next(error);   // e.g. Secrets Manager not reachable -> 500
  }
}

// 403 if the logged-in user's role is not one of the allowed roles.
// The role comes from the token, never from the request body.
function requireRole(...roles) {
  return async (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      // Recorded so repeated attempts to reach admin/organiser routes show up in monitoring
      await writeAudit({
        action: 'ACCESS_DENIED_ROLE',
        actorId: req.user ? req.user.id : null,
        targetType: 'route',
        targetId: `${req.method} ${req.baseUrl}${req.path}`,
        ip: clientIp(req),
        details: { role: req.user ? req.user.role : null }
      });
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'You do not have permission to do this.' }
      });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
