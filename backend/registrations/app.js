// S3 Registration & Ticketing: the Express app (middleware + routes).
// It does NOT start a server. Two files use it, same as backend/identity:
//   server.js  -> runs it on your PC (npm run dev)
//   lambda.js  -> runs it on Lambda (eventhub-registrations)
require('dotenv').config({ quiet: true });

const express = require('express');
const cors = require('cors');
const { requireJson, parseLambdaBody, requestLogger } = require('./shared/http');
const registrationRoutes = require('./routes/registrations');

const app = express();

// Do not tell visitors which framework we use (removes the "X-Powered-By: Express" header)
app.disable('x-powered-by');

// Log every request with its status code (JSON, used by the CloudWatch metric filters)
app.use(requestLogger);

// This API only ever answers JSON, and never inside a frame. These headers cost nothing
// and close off clickjacking and content-type sniffing even if a browser is pointed here.
app.use((req, res, next) => {
  res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cache-Control', 'no-store');   // tickets must not sit in a shared cache
  next();
});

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
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'registrations',
    environment: process.env.NODE_ENV || 'development',
    runtime: process.env.AWS_LAMBDA_FUNCTION_NAME ? 'lambda' : 'pc'
  });
});

// S3 routes (the router owns the full paths, because they live under two prefixes)
app.use('/api', registrationRoutes);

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
