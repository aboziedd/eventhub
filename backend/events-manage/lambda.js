// Runs the SAME Express app on AWS Lambda (same as Lab 07).
// serverless-http turns the API Gateway event into an Express request,
// and the Express response back into the answer Lambda returns.
const serverless = require('serverless-http');
const app = require('./app');

module.exports.handler = serverless(app, {
  // Keep the caller's IP from API Gateway (used by the login rate limit and the audit log)
  request(req, event) {
    req.sourceIp = event.requestContext && event.requestContext.http
      ? event.requestContext.http.sourceIp
      : undefined;
  }
});
