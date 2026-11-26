// S1 Identity & Administration: the Express app (middleware + routes).
// It does NOT start a server. Two files use it (same as the Lab 07 project):
//   server.js  -> runs it on your PC (npm run dev)
//   lambda.js  -> runs it on Lambda (eventhub-identity)
require('dotenv').config({ quiet: true });

const express = require('express');
const cors = require('cors');

const app = express();

// Log every request
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl}`);
  next();
});

// Only our own website may call the API from a browser
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8080')
  .split(',')
  .map((origin) => origin.trim());

app.use(cors({ origin: allowedOrigins }));

app.use(express.json());

// Health check: proves the deployment works without touching the database.
// AWS sets AWS_LAMBDA_FUNCTION_NAME inside every Lambda, so runtime is "lambda" in the cloud and "pc" locally.
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'identity',
    environment: process.env.NODE_ENV || 'development',
    runtime: process.env.AWS_LAMBDA_FUNCTION_NAME ? 'lambda' : 'pc'
  });
});

// Route not found
app.use((req, res) => {
  res.status(404).json({
    error: { code: 'ROUTE_NOT_FOUND', message: 'Route not found.' }
  });
});

// Central error handler
app.use((error, req, res, next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON.' }
    });
  }
  console.error(error);
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' }
  });
});

module.exports = app;
