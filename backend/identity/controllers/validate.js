// Input checks shared by the S1 controllers. Each returns an error message, or null if the value is fine.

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

function checkPassword(password, label = 'Password') {
  // bcrypt only uses the first 72 bytes, so longer passwords are refused
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return `${label} must contain between 8 and 72 characters.`;
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return `${label} must contain at least one letter and one number.`;
  }
  return null;
}

module.exports = { sendError, checkText, checkEmail, checkPassword };
