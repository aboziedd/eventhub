// Login rate limit: counts failed logins per IP + email in LOGIN_ATTEMPTS_TABLE.
// After MAX_FAILS failures the login is blocked until the record expires (TTL on expiresAt).
// Stored in DynamoDB because Lambda memory is not shared between requests.
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, UpdateCommand, DeleteCommand
} = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.LOGIN_ATTEMPTS_TABLE;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const keyFor = (ip, email) => `${ip}#${email}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

async function isBlocked(ip, email) {
  const result = await db.send(new GetCommand({ TableName: TABLE, Key: { id: keyFor(ip, email) } }));
  const item = result.Item;
  // DynamoDB deletes expired items with a delay, so also check the time ourselves
  return Boolean(item && item.count >= MAX_FAILS && item.expiresAt > nowSeconds());
}

async function recordFailure(ip, email) {
  await db.send(new UpdateCommand({
    TableName: TABLE,
    Key: { id: keyFor(ip, email) },
    UpdateExpression: 'ADD #c :one SET expiresAt = :exp',   // +1 failure, restart the 15 minutes
    ExpressionAttributeNames: { '#c': 'count' },             // "count" is a reserved word
    ExpressionAttributeValues: { ':one': 1, ':exp': nowSeconds() + LOCK_MINUTES * 60 }
  }));
}

async function clearFailures(ip, email) {
  await db.send(new DeleteCommand({ TableName: TABLE, Key: { id: keyFor(ip, email) } }));
}

module.exports = { isBlocked, recordFailure, clearFailures, MAX_FAILS, LOCK_MINUTES };
