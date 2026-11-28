// A simple limit on registering and checking in (per user, per minute).
// The counter is kept in this Lambda's memory, so it only counts inside one running copy.
// Duplicate registrations and guessed ticket codes are stopped by DynamoDB and the long codes.
const buckets = new Map();

function rateLimit(name, max, windowSeconds) {
  return (req, res, next) => {
    const key = `${name}:${req.user ? req.user.id : 'anonymous'}`;
    const now = Date.now();
    const bucket = buckets.get(key);

    if (!bucket || now > bucket.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
      return next();
    }
    if (bucket.count >= max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts. Please wait and try again.' }
      });
    }
    bucket.count += 1;
    return next();
  };
}

module.exports = { rateLimit };
