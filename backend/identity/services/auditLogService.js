// Reads the audit log (AUDIT_LOGS_TABLE) for the admin page.
// Writing is done by shared/audit.js. Nobody can edit or delete entries through the API.
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand } = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.AUDIT_LOGS_TABLE;
const MAX_RESULTS = 200;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// Newest first, optionally only one action (e.g. LOGIN_FAILED) and/or only after a date
async function listEntries({ action, from }) {
  const result = await db.send(new ScanCommand({ TableName: TABLE }));
  return result.Items
    .filter((e) => !action || e.action === action)
    .filter((e) => !from || e.createdAt >= from)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_RESULTS);
}

module.exports = { listEntries };
