// Users in the DynamoDB table USERS_TABLE (eventhub-users).
// password_hash is stored here but is NEVER returned to the client: use publicUser().
const { randomUUID } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand
} = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.USERS_TABLE;

// No keys in the code: on Lambda the IAM role gives permission, on the PC the "floci" profile does
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// Find a user by email using the email-index (no full table scan)
async function findByEmail(email) {
  const result = await db.send(new QueryCommand({
    TableName: TABLE,
    IndexName: 'email-index',
    KeyConditionExpression: 'email = :e',
    ExpressionAttributeValues: { ':e': email }
  }));
  return result.Items[0] || null;
}

async function findById(id) {
  const result = await db.send(new GetCommand({ TableName: TABLE, Key: { id } }));
  return result.Item || null;
}

async function createUser({ name, email, passwordHash }) {
  const user = {
    id: randomUUID(),            // the server creates the id
    name,
    email,
    passwordHash,
    role: 'Student',             // every new account is a Student; the client cannot choose
    status: 'active',
    createdAt: new Date().toISOString()
  };
  await db.send(new PutCommand({ TableName: TABLE, Item: user }));
  return user;
}

// What the API may show about a user
function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt
  };
}

module.exports = { findByEmail, findById, createUser, publicUser };
