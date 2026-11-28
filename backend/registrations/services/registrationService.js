// Registrations in REGISTRATIONS_TABLE (eventhub-registrations).
// This is the only Lambda that changes registrations and events.registeredCount.
const { createHash, randomInt } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, QueryCommand, UpdateCommand, TransactWriteCommand
} = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.REGISTRATIONS_TABLE;
const EVENTS_TABLE = process.env.EVENTS_TABLE;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// The same event + student always gives the same id, so a second registration
// hits the first one and DynamoDB refuses it (no duplicate rows).
function registrationId(eventId, userId) {
  return createHash('sha256').update(`${eventId}#${userId}`).digest('hex').slice(0, 32);
}

// Random ticket code like ABCDE-23456. I, L, O, 0 and 1 are left out because they look alike.
function newTicketCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 10; i += 1) code += alphabet[randomInt(alphabet.length)];
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

async function findEvent(eventId) {
  const result = await db.send(new GetCommand({ TableName: EVENTS_TABLE, Key: { id: eventId } }));
  return result.Item || null;
}

async function findById(id) {
  const result = await db.send(new GetCommand({ TableName: TABLE, Key: { id } }));
  return result.Item || null;
}

// Register a student. The ticket and the seat are saved in one transaction,
// so two students cannot both take the last seat.
// Returns { ok: true, registration } or { ok: false, reason }.
async function register(eventId, userId) {
  const event = await findEvent(eventId);
  if (!event) return { ok: false, reason: 'EVENT_NOT_FOUND' };
  if (event.status !== 'published') return { ok: false, reason: 'EVENT_NOT_PUBLISHED' };

  const now = new Date().toISOString();
  const registration = {
    id: registrationId(eventId, userId),
    eventId,
    userId,                        // from the login token, never from the body
    ticketCode: newTicketCode(),
    status: 'registered',
    checkedInAt: null,
    createdAt: now,
    updatedAt: now
  };

  try {
    await db.send(new TransactWriteCommand({
      TransactItems: [
        {
          // 1. Save the ticket, unless the student already has one (a cancelled one can be replaced)
          Put: {
            TableName: TABLE,
            Item: registration,
            ConditionExpression: 'attribute_not_exists(id) OR #s = :cancelled',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':cancelled': 'cancelled' }
          }
        },
        {
          // 2. Take a seat, only if one is left (capacity and status are reserved words, hence the #)
          Update: {
            TableName: EVENTS_TABLE,
            Key: { id: eventId },
            UpdateExpression: 'SET registeredCount = registeredCount + :one',
            ConditionExpression: 'registeredCount < #cap AND #st = :published',
            ExpressionAttributeNames: { '#cap': 'capacity', '#st': 'status' },
            ExpressionAttributeValues: { ':one': 1, ':published': 'published' }
          }
        }
      ]
    }));
    return { ok: true, registration };
  } catch (error) {
    if (error.name === 'TransactionCanceledException') {
      // The reasons come back in the same order as the two steps above
      const [ticket, seat] = error.CancellationReasons || [];
      if (ticket && ticket.Code === 'ConditionalCheckFailed') {
        return { ok: false, reason: 'ALREADY_REGISTERED' };
      }
      if (seat && seat.Code === 'ConditionalCheckFailed') {
        return { ok: false, reason: 'EVENT_FULL' };
      }
    }
    throw error;
  }
}

// Cancel a ticket and give the seat back, in one transaction.
async function cancel(id, userId) {
  const existing = await findById(id);
  if (!existing) return { ok: false, reason: 'NOT_FOUND' };
  if (existing.userId !== userId) return { ok: false, reason: 'NOT_OWNER' };
  if (existing.status !== 'registered') return { ok: false, reason: 'NOT_ACTIVE' };

  try {
    await db.send(new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            TableName: TABLE,
            Key: { id },
            UpdateExpression: 'SET #s = :cancelled, updatedAt = :now',
            ConditionExpression: '#s = :registered AND userId = :u',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: {
              ':cancelled': 'cancelled', ':registered': 'registered',
              ':u': userId, ':now': new Date().toISOString()
            }
          }
        },
        {
          Update: {
            TableName: EVENTS_TABLE,
            Key: { id: existing.eventId },
            UpdateExpression: 'SET registeredCount = registeredCount - :one',
            ConditionExpression: 'registeredCount > :zero',
            ExpressionAttributeValues: { ':one': 1, ':zero': 0 }
          }
        }
      ]
    }));
    return { ok: true, eventId: existing.eventId };
  } catch (error) {
    if (error.name === 'TransactionCanceledException') return { ok: false, reason: 'NOT_ACTIVE' };
    throw error;
  }
}

async function listByUser(userId) {
  const result = await db.send(new QueryCommand({
    TableName: TABLE,
    IndexName: 'userId-index',
    KeyConditionExpression: 'userId = :u',
    ExpressionAttributeValues: { ':u': userId }
  }));
  return (result.Items || []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function listByEvent(eventId) {
  const result = await db.send(new QueryCommand({
    TableName: TABLE,
    IndexName: 'eventId-index',
    KeyConditionExpression: 'eventId = :e',
    ExpressionAttributeValues: { ':e': eventId }
  }));
  return (result.Items || []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function findByTicketCode(ticketCode) {
  const result = await db.send(new QueryCommand({
    TableName: TABLE,
    IndexName: 'ticketCode-index',
    KeyConditionExpression: 'ticketCode = :t',
    ExpressionAttributeValues: { ':t': ticketCode }
  }));
  return (result.Items && result.Items[0]) || null;
}

// Check a ticket in. The condition makes sure a ticket works only once.
async function checkIn(id) {
  try {
    const result = await db.send(new UpdateCommand({
      TableName: TABLE,
      Key: { id },
      UpdateExpression: 'SET checkedInAt = :now, updatedAt = :now',
      ConditionExpression: '#s = :registered AND attribute_type(checkedInAt, :null)',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: {
        ':now': new Date().toISOString(), ':registered': 'registered', ':null': 'NULL'
      },
      ReturnValues: 'ALL_NEW'
    }));
    return { ok: true, registration: result.Attributes };
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') {
      return { ok: false, reason: 'ALREADY_CHECKED_IN_OR_CANCELLED' };
    }
    throw error;
  }
}

module.exports = {
  registrationId, findEvent, findById, register, cancel,
  listByUser, listByEvent, findByTicketCode, checkIn
};
