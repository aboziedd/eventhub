// Small helpers for requests.

// POST, PUT and PATCH must send JSON. Anything else (form data, plain text...) -> 415.
function requireJson(req, res, next) {
  const hasBody = ['POST', 'PUT', 'PATCH'].includes(req.method) && Number(req.headers['content-length'] || 0) > 0;
  if (hasBody && !req.is('application/json')) {
    return res.status(415).json({
      error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json.' }
    });
  }
  next();
}

// On Lambda, serverless-http already puts the raw body on req.body as bytes (a Buffer),
// so express.json() skips it. This turns those bytes into the JSON object, like on the PC.
// Runs after express.json(). Broken JSON -> 400, same answer as on the PC.
function parseLambdaBody(req, res, next) {
  if (!Buffer.isBuffer(req.body)) {
    return next();
  }
  const text = req.body.toString('utf8');
  if (text.length > 10 * 1024) {
    return res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' }
    });
  }
  try {
    req.body = text ? JSON.parse(text) : {};
    next();
  } catch (error) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON.' }
    });
  }
}

// Logs one line per request when the answer is sent, with the status code, as JSON:
//   {"type":"request","method":"POST","path":"/api/auth/login","status":401,"ms":12,"userId":null}
// CloudWatch metric filters count these lines (e.g. how many 403 or 500 answers).
// Only the path is logged: no body, no query string, no headers, so no passwords or tokens.
function requestLogger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    console.log(JSON.stringify({
      type: 'request',
      method: req.method,
      path: req.originalUrl.split('?')[0],   // full path, without the query string
      status: res.statusCode,
      ms: Date.now() - start,
      userId: req.user ? req.user.id : null
    }));
  });
  next();
}

// The caller's IP address. On Lambda it comes from API Gateway (set in lambda.js), on the PC from Express.
function clientIp(req) {
  return req.sourceIp || req.ip || 'unknown';
}

module.exports = { requireJson, parseLambdaBody, requestLogger, clientIp };
