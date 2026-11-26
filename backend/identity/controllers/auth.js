const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const userService = require('../services/userService');
const loginAttempts = require('../services/loginAttemptService');
const { getJwtSecret } = require('../shared/secrets');
const { writeAudit } = require('../shared/audit');
const { clientIp } = require('../shared/http');

const BCRYPT_ROUNDS = 10;
// Used when the email does not exist, so a wrong email takes as long as a wrong password
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function checkText(value, label, min, max) {
  if (typeof value !== 'string') {
    return `${label} is required.`;
  }
  const length = value.trim().length;
  if (length < min || length > max) {
    return `${label} must contain between ${min} and ${max} characters.`;
  }
  return null;
}

function checkEmail(email) {
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > 100) {
    return 'Email must be a valid email address.';
  }
  return null;
}

function checkPassword(password) {
  // bcrypt only uses the first 72 bytes, so longer passwords are refused
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return 'Password must contain between 8 and 72 characters.';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

// POST /api/auth/register  { name, email, password }  -> 201 new Student account
async function register(req, res, next) {
  try {
    const { name, email, password } = req.body || {};

    const problem = checkText(name, 'Name', 2, 60) || checkEmail(email) || checkPassword(password);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const cleanEmail = email.trim().toLowerCase();
    if (await userService.findByEmail(cleanEmail)) {
      return sendError(res, 409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }

    // Any "role" sent in the body is ignored: new accounts are always Students
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await userService.createUser({ name: name.trim(), email: cleanEmail, passwordHash });

    await writeAudit({ action: 'USER_REGISTERED', actorId: user.id, targetType: 'user', targetId: user.id, ip: clientIp(req) });
    res.status(201).json(userService.publicUser(user));
  } catch (error) {
    next(error);
  }
}

// POST /api/auth/login  { email, password }  -> 200 { token, user }
async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Email and password are required.');
    }

    const cleanEmail = email.trim().toLowerCase();
    const ip = clientIp(req);

    // Rate limit: too many failures for this IP + email -> 429, the password is not even checked
    if (await loginAttempts.isBlocked(ip, cleanEmail)) {
      await writeAudit({ action: 'LOGIN_BLOCKED', targetType: 'user', details: { email: cleanEmail }, ip });
      return sendError(res, 429, 'TOO_MANY_ATTEMPTS',
        `Too many failed logins. Try again in ${loginAttempts.LOCK_MINUTES} minutes.`);
    }

    const user = await userService.findByEmail(cleanEmail);
    const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

    // Same answer for "no such email" and "wrong password", so attackers cannot find valid emails
    if (!user || !passwordOk) {
      await loginAttempts.recordFailure(ip, cleanEmail);
      await writeAudit({ action: 'LOGIN_FAILED', actorId: user ? user.id : null, targetType: 'user', details: { email: cleanEmail }, ip });
      return sendError(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }

    if (user.status === 'suspended') {
      await writeAudit({ action: 'LOGIN_SUSPENDED', actorId: user.id, targetType: 'user', targetId: user.id, ip });
      return sendError(res, 403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Contact the administrator.');
    }

    await loginAttempts.clearFailures(ip, cleanEmail);

    const secret = await getJwtSecret();
    const token = jwt.sign(
      { sub: user.id, role: user.role, name: user.name },
      secret,
      { algorithm: 'HS256', expiresIn: '1h' }
    );

    await writeAudit({ action: 'LOGIN_SUCCESS', actorId: user.id, targetType: 'user', targetId: user.id, ip });
    res.status(200).json({ token, user: userService.publicUser(user) });
  } catch (error) {
    next(error);
  }
}

// POST /api/auth/logout  -> 204
// The token is stateless: logging out means the browser deletes it. We record the logout for the audit log.
async function logout(req, res, next) {
  try {
    await writeAudit({ action: 'LOGOUT', actorId: req.user.id, targetType: 'user', targetId: req.user.id, ip: clientIp(req) });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

module.exports = { register, login, logout };
