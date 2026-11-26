// Organiser role requests in ORGANISER_REQUESTS_TABLE (eventhub-organiser-requests).
// status: pending -> approved or rejected (decided once, by an Admin)
const { randomUUID } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, UpdateCommand
} = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.ORGANISER_REQUESTS_TABLE;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// All requests of one user, newest first (userId-index)
async function findByUser(userId) {
  const result = await db.send(new QueryCommand({
    TableName: TABLE,
    IndexName: 'userId-index',
    KeyConditionExpression: 'userId = :u',
    ExpressionAttributeValues: { ':u': userId }
  }));
  return result.Items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function findById(id) {
  const result = await db.send(new GetCommand({ TableName: TABLE, Key: { id } }));
  return result.Item || null;
}

async function createRequest({ userId, userName, clubName, reason }) {
  const request = {
    id: randomUUID(),
    userId,
    userName,
    clubName,
    reason,
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  await db.send(new PutCommand({ TableName: TABLE, Item: request }));
  return request;
}

// Admin list, optionally only one status, oldest first (first come, first served)
async function listRequests(status) {
  const result = await db.send(new ScanCommand({ TableName: TABLE }));
  return result.Items
    .filter((r) => !status || r.status === status)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

// Approve or reject. The condition makes sure a request is only decided once,
// even if two admins click at the same time. Returns null if it was already decided.
async function decide(id, decision, adminId) {
  try {
    const result = await db.send(new UpdateCommand({
      TableName: TABLE,
      Key: { id },
      UpdateExpression: 'SET #s = :d, reviewedBy = :a, reviewedAt = :t',
      ConditionExpression: '#s = :pending',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: {
        ':d': decision, ':a': adminId, ':t': new Date().toISOString(), ':pending': 'pending'
      },
      ReturnValues: 'ALL_NEW'
    }));
    return result.Attributes;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return null;
    throw error;
  }
}

module.exports = { findByUser, findById, createRequest, listRequests, decide };
