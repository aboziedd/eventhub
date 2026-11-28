// The email-sender Lambda (eventhub-email-sender). SQS starts it with the jobs the
// registrations Lambda queued. After 3 failures a job goes to the dead-letter queue.
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand } = require('@aws-sdk/lib-dynamodb');

const secrets = new SecretsManagerClient({});
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const USERS_TABLE = process.env.USERS_TABLE;
const FROM = process.env.EMAIL_FROM || 'EventHub <onboarding@resend.dev>';

// Read once per cold start and keep in memory, so Secrets Manager is not called per message
let cachedApiKey = null;
async function getApiKey() {
  if (cachedApiKey === null) {
    const result = await secrets.send(new GetSecretValueCommand({
      SecretId: process.env.RESEND_SECRET_NAME
    }));
    cachedApiKey = result.SecretString;
  }
  return cachedApiKey;
}

// Escape every value put into the email, so an event title cannot add HTML to it
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

// Look up the student's email and name only (never the password hash).
// "name" is a reserved word in DynamoDB, hence #n.
async function findRecipient(userId) {
  try {
    const result = await db.send(new GetCommand({
      TableName: USERS_TABLE,
      Key: { id: userId },
      ProjectionExpression: 'email, #n',
      ExpressionAttributeNames: { '#n': 'name' }
    }));
    return result.Item || null;
  } catch (error) {
    // No read permission: log it and skip this message
    console.error(JSON.stringify({ type: 'lookup-failed', table: USERS_TABLE, error: error.name }));
    return null;
  }
}

async function sendOne(job, apiKey, live) {
  const user = await findRecipient(job.userId);

  if (!user || !user.email) {
    // The user no longer exists: returning normally deletes the message instead of retrying it
    console.warn(JSON.stringify({ type: 'email.skipped', reason: 'no_recipient', userId: job.userId }));
    return;
  }

  // The event details come in the message, because this Lambda may only read eventhub-users
  const title = job.eventTitle || 'your event';
  const subject = `Your EventHub ticket: ${title}`;
  const where = job.eventVenue && job.eventStartsAt
    ? `<p>${escapeHtml(job.eventVenue)} &middot; ${escapeHtml(job.eventStartsAt)}</p>` : '';
  const html = `
    <p>Hello ${escapeHtml(user.name || 'there')},</p>
    <p>You are registered for <strong>${escapeHtml(title)}</strong>.</p>
    <p>Your ticket code is <strong>${escapeHtml(job.ticketCode)}</strong>.
       Show it at the door to be checked in.</p>
    ${where}
    <p>See you there,<br>EventHub</p>`;

  // No real Resend key yet (setup-all.sh stores "NOT-SET"), so log instead of sending.
  // The email address itself is never logged.
  if (!live) {
    console.log(JSON.stringify({
      type: 'email.skipped', reason: 'no_api_key',
      eventId: job.eventId, userId: job.userId, recipientResolved: true
    }));
    return;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [user.email], subject, html })
  });

  if (!response.ok) {
    // 401/403: the API key is wrong and retrying will not fix it, so log and drop the message.
    // Other errors (429, 5xx, timeout) are thrown so SQS tries again. Only the status is logged.
    if (response.status === 401 || response.status === 403) {
      console.error(JSON.stringify({
        type: 'email.failed', reason: 'bad_api_key', status: response.status,
        hint: 'Set a real key: aws secretsmanager put-secret-value --secret-id eventhub/resend-api-key --secret-string re_xxx'
      }));
      return;
    }
    throw new Error(`Resend answered ${response.status}`);
  }
  console.log(JSON.stringify({ type: 'email.sent', eventId: job.eventId, userId: job.userId }));
}

exports.handler = async (event) => {
  const apiKey = await getApiKey();
  const batchItemFailures = [];

  // "NOT-SET" is the placeholder setup-all.sh seeds until a real Resend key is added.
  const live = Boolean(apiKey) && apiKey !== 'NOT-SET';

  for (const record of event.Records || []) {
    try {
      const job = JSON.parse(record.body);
      await sendOne(job, apiKey, live);
    } catch (error) {
      console.error(JSON.stringify({
        type: 'email.failed', messageId: record.messageId, error: error.message
      }));
      // Only this message is retried; the rest of the batch is not re-delivered
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
};
