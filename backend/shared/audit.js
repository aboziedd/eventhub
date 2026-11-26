// Records a security-relevant action (login, failed login, role change, delete...)
// in the eventhub-audit-logs table, and prints the same line to the logs (CloudWatch).
// Never pass passwords, tokens or keys in "details".
const { randomUUID } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

async function writeAudit({ action, actorId = null, targetType = null, targetId = null, ip = null, details = {} }) {
  const entry = {
    id: randomUUID(),
    action,
    actorId,
    targetType,
    targetId,
    ip,
    details,
    createdAt: new Date().toISOString()
  };
  console.log(JSON.stringify({ type: 'audit', ...entry }));

  try {
    await db.send(new PutCommand({ TableName: process.env.AUDIT_LOGS_TABLE, Item: entry }));
  } catch (error) {
    // A failed audit write must not break the user's request, but it must be visible in the logs
    console.error(JSON.stringify({ type: 'audit-write-failed', action, error: error.name }));
  }
}

module.exports = { writeAudit };
