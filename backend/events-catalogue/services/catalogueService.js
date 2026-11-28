// S2b Event Catalogue: the public, read-only view of events.
// The only field this Lambda writes on an event is posterKey.
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, GetCommand, ScanCommand, UpdateCommand
} = require('@aws-sdk/lib-dynamodb');

const EVENTS_TABLE = process.env.EVENTS_TABLE;
const CATEGORIES_TABLE = process.env.CATEGORIES_TABLE;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

// The event fields the public may see (listed one by one, so nothing else leaks).
function publicView(event) {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    categoryId: event.categoryId,
    venue: event.venue,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    capacity: event.capacity,
    registeredCount: event.registeredCount,
    seatsLeft: Math.max(0, event.capacity - event.registeredCount),
    posterKey: event.posterKey || null,
    createdAt: event.createdAt
  };
}

// One event, only if it is published
async function findPublished(id) {
  const result = await db.send(new GetCommand({ TableName: EVENTS_TABLE, Key: { id } }));
  const event = result.Item;
  if (!event || event.status !== 'published') return null;
  return event;
}

// The full event, used to check who owns it before a poster upload
async function findAny(id) {
  const result = await db.send(new GetCommand({ TableName: EVENTS_TABLE, Key: { id } }));
  return result.Item || null;
}

// Search published events. DynamoDB does the filtering, and the search values are
// passed as parameters, so a search term cannot change the query.
async function search({ q, categoryId, date, sort = 'date', limit = 20 }) {
  const names = { '#s': 'status' };
  const values = { ':published': 'published' };
  const filters = ['#s = :published'];

  if (categoryId) {
    names['#c'] = 'categoryId';
    values[':c'] = categoryId;
    filters.push('#c = :c');
  }
  if (date) {
    // All events that start on that calendar day (ISO strings sort like text)
    values[':dayStart'] = `${date}T00:00:00.000Z`;
    values[':dayEnd'] = `${date}T23:59:59.999Z`;
    filters.push('startsAt BETWEEN :dayStart AND :dayEnd');
  }

  const result = await db.send(new ScanCommand({
    TableName: EVENTS_TABLE,
    FilterExpression: filters.join(' AND '),
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values
  }));

  let events = result.Items || [];

  // Keyword search on title and description, done in Node because DynamoDB has no
  // case-insensitive "contains"
  if (q) {
    const needle = q.toLowerCase();
    events = events.filter((event) =>
      event.title.toLowerCase().includes(needle)
      || (event.description || '').toLowerCase().includes(needle));
  }

  const sorters = {
    date: (a, b) => a.startsAt.localeCompare(b.startsAt),
    title: (a, b) => a.title.localeCompare(b.title),
    seats: (a, b) => (b.capacity - b.registeredCount) - (a.capacity - a.registeredCount)
  };
  events.sort(sorters[sort]);

  return events.slice(0, limit).map(publicView);
}

async function listCategories() {
  const result = await db.send(new ScanCommand({ TableName: CATEGORIES_TABLE }));
  return (result.Items || []).sort((a, b) => a.name.localeCompare(b.name));
}

async function categoryExists(id) {
  const result = await db.send(new GetCommand({ TableName: CATEGORIES_TABLE, Key: { id } }));
  return Boolean(result.Item);
}

// Save the poster's S3 key on the event
async function setPosterKey(id, posterKey) {
  const result = await db.send(new UpdateCommand({
    TableName: EVENTS_TABLE,
    Key: { id },
    UpdateExpression: 'SET posterKey = :k, updatedAt = :now',
    ConditionExpression: 'attribute_exists(id)',
    ExpressionAttributeValues: { ':k': posterKey, ':now': new Date().toISOString() },
    ReturnValues: 'ALL_NEW'
  }));
  return result.Attributes;
}

module.exports = {
  publicView, findPublished, findAny, search, listCategories, categoryExists, setPosterKey
};
