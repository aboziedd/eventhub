// Registrations in REGISTRATIONS_TABLE (eventhub-registrations).
// This Lambda is the only one allowed to create and change registrations, and the
// only one allowed to move events.registeredCount
// (see docs/api-contract.md and infra/iam/registrations-policy.json).
const { createHash, randomInt } = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, QueryCommand, UpdateCommand, TransactWriteCommand
} = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.REGISTRATIONS_TABLE;
const EVENTS_TABLE = process.env.EVENTS_TABLE;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// The table key is "id" (see infra/setup-all.sh), so a random id would let the same
// student register twice. Instead the id is DERIVED from the event and the user, the
// same way a UUIDv5 is: one pair of ids always gives the same UUID. A second
// registration therefore collides with the first, and "attribute_not_exists(id)"
// rejects it inside DynamoDB - no read-then-write race, no duplicate row.
function registrationId(eventId, userId) {
  const hash = createHash('sha1').update(`eventhub:registration:${eventId}:${userId}`).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;   // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80;   // RFC 4122 variant
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Ticket codes are random, not sequential, so one ticket never reveals another.
// I, L, O, 0 and 1 are left out so a code read off a phone screen is unambiguous.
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

/**
 * Register a student for an event.
 * Capacity and "no duplicates" are enforced together in ONE DynamoDB transaction,
 * so two students clicking Register on the last seat cannot both succeed.
 * @returns {{ok: true, registration: object} | {ok: false, reason: string}}
 *   reason: EVENT_NOT_FOUND | EVENT_NOT_PUBLISHED | EVENT_FULL | ALREADY_REGISTERED
 */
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
          // (a) create the ticket, unless this student already has a live one.
          // A cancelled row may be replaced, so somebody who changes their mind can come back.
          Put: {
            TableName: TABLE,
            Item: registration,
            ConditionExpression: 'attribute_not_exists(id) OR #s = :cancelled',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':cancelled': 'cancelled' }
          }
        },
        {
          // (b) take a seat, only if one is left. Atomic: no read-then-write gap.
          // "capacity" and "status" are reserved words in DynamoDB, so both are aliased.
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
      // CancellationReasons lines up with TransactItems, so we can tell the two apart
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

/** Cancel a registration and give the seat back, in one transaction. */
async function cancel(id, userId) {
  const existing = await findById(id);
  if (!existing) return { ok: false, reason: 'NOT_FOUND' };
  // Ownership is checked here, not in the URL: the row must belong to the caller.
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

/** Check a ticket in. A ticket works exactly once: the condition enforces it. */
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
