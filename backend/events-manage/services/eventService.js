// Events in EVENTS_TABLE (eventhub-events). This Lambda is the only one allowed to create,
// edit and delete events (see docs/api-contract.md and infra/iam/events-manage-policy.json).
const { randomUUID } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand, DeleteCommand
} = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.EVENTS_TABLE;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

async function findById(id) {
  const result = await db.send(new GetCommand({ TableName: TABLE, Key: { id } }));
  return result.Item || null;
}

// "My events": every event of one organiser, soonest first (organiserId-index)
async function listByOrganiser(organiserId) {
  const result = await db.send(new QueryCommand({
    TableName: TABLE,
    IndexName: 'organiserId-index',
    KeyConditionExpression: 'organiserId = :o',
    ExpressionAttributeValues: { ':o': organiserId }
  }));
  return result.Items.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

async function createEvent(organiserId, fields) {
  const now = new Date().toISOString();
  const event = {
    id: randomUUID(),
    organiserId,            // from the login token, never from the body
    ...fields,              // title, description, categoryId, venue, startsAt, endsAt, capacity
    registeredCount: 0,     // only the registrations service changes this
    status: 'draft',        // every new event starts as a draft (not visible to students)
    createdAt: now,
    updatedAt: now
  };
  await db.send(new PutCommand({ TableName: TABLE, Item: event }));
  return event;
}

// Change some fields. Returns the updated event, or null if it no longer exists.
async function updateEvent(id, changes) {
  // Builds "SET updatedAt = :updatedAt, #title = :title, ..." from the fields we were given.
  // The # is needed because some field names (status, capacity) are reserved words in DynamoDB.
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
      ConditionExpression: 'attribute_exists(id)',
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

// Delete only if nobody is registered. The check happens inside DynamoDB in the same step,
// so a registration arriving at the same moment cannot be lost. Returns false if someone is registered.
async function deleteEvent(id) {
  try {
    await db.send(new DeleteCommand({
      TableName: TABLE,
      Key: { id },
      ConditionExpression: 'registeredCount = :zero',
      ExpressionAttributeValues: { ':zero': 0 }
    }));
    return true;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return false;
    throw error;
  }
}

module.exports = { findById, listByOrganiser, createEvent, updateEvent, deleteEvent };
