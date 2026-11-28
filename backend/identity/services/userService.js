// Users in the DynamoDB table USERS_TABLE (eventhub-users).
// password_hash is stored here but is NEVER returned to the client: use publicUser().
const { randomUUID } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand, ScanCommand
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

// Change some fields of one user, e.g. { name } or { role } or { status } or { passwordHash }.
// Returns the updated user, or null if the user does not exist.
async function updateUser(id, changes) {
  // Builds "SET updatedAt = :updatedAt, #name = :name, ..." from the fields we were given.
  // The # is needed because name, role and status are reserved words in DynamoDB.
  let expression = 'SET updatedAt = :updatedAt';
  const names = {};
  const values = { ':updatedAt': new Date().toISOString() };
  for (const field of Object.keys(changes)) {
    expression += `, #${field} = :${field}`;
    names[`#${field}`] = field;
    values[`:${field}`] = changes[field];
  }

  try {
    const result = await db.send(new UpdateCommand({
      TableName: TABLE,
      Key: { id },
      UpdateExpression: expression,
      ConditionExpression: 'attribute_exists(id)',   // only update users that exist
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ReturnValues: 'ALL_NEW'
    }));
    return result.Attributes;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return null;
    throw error;
  }
}

// Admin search: every user whose name or email contains the text (not case sensitive).
// Scan reads the whole table, which is fine for a university-sized user list.
async function listUsers(search = '') {
  const result = await db.send(new ScanCommand({ TableName: TABLE }));
  const text = search.trim().toLowerCase();
  return result.Items
    .filter((u) => !text || u.name.toLowerCase().includes(text) || u.email.includes(text))
    .sort((a, b) => a.name.localeCompare(b.name));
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

module.exports = { findByEmail, findById, createUser, updateUser, listUsers, publicUser };
