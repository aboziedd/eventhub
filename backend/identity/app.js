// S1 Identity & Administration: the Express app (middleware + routes).
// It does NOT start a server. Two files use it (same as the Lab 07 project):
//   server.js  -> runs it on your PC (npm run dev)
//   lambda.js  -> runs it on Lambda (eventhub-identity)
require('dotenv').config({ quiet: true });

const express = require('express');
const cors = require('cors');
const { requireJson, parseLambdaBody, requestLogger } = require('./shared/http');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const organiserRequestRoutes = require('./routes/organiserRequests');
const adminRoutes = require('./routes/admin');

const app = express();

// Do not tell visitors which framework we use (removes the "X-Powered-By: Express" header)
app.disable('x-powered-by');

// Log every request with its status code (JSON, used by the CloudWatch metric filters)
app.use(requestLogger);

// Only our own website may call the API from a browser
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8080')
  .split(',')
  .map((origin) => origin.trim());

app.use(cors({ origin: allowedOrigins }));

// Bodies must be JSON (415 otherwise), max 10 KB
app.use(requireJson);
app.use(express.json({ limit: '10kb' }));
app.use(parseLambdaBody);   // needed on Lambda only, see shared/http.js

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

// S1 routes
app.use('/api/auth', authRoutes);     // register, login, logout
app.use('/api/users', userRoutes);    // my profile
app.use('/api/organiser-requests', organiserRequestRoutes);   // ask to become an Organiser
app.use('/api/admin', adminRoutes);   // Admin only: users, organiser requests, audit log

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
