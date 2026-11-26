// Runs the SAME Express app on AWS Lambda (same as Lab 07).
// serverless-http turns the API Gateway event into an Express request,
// and the Express response back into the answer Lambda returns.
const serverless = require('serverless-http');
const app = require('./app');

module.exports.handler = serverless(app);   // Lambda setting: handler = lambda.handler
