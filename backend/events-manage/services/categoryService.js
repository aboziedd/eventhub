// Checks that a category id is one of the seeded categories (eventhub-categories).
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand } = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.CATEGORIES_TABLE;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

async function exists(id) {
  const result = await db.send(new GetCommand({ TableName: TABLE, Key: { id } }));
  return Boolean(result.Item);
}

module.exports = { exists };
