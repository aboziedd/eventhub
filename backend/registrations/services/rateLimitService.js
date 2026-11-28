// A small brake on the two routes that could be hammered: registering and checking in.
// Kept as a service, like Adam's loginAttemptService in backend/identity.
//
// Honest limitation: the counter lives in this Lambda container's memory, so it only
// slows an attacker down per warm container, not across the whole account. The strong
// protections are elsewhere and are NOT rate limits: a second registration is refused by
// the DynamoDB condition, and a ticket code is 31^10 (about 8x10^14) combinations, so
// guessing one is not realistic. A shared counter would need its own DynamoDB table, and
// this Lambda's IAM policy deliberately does not grant one
// (infra/iam/registrations-policy.json).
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
