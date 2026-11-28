// The email-sender Lambda (eventhub-email-sender). Handler: lambda.handler, so the shared
// infra/deploy-lambda.sh script deploys it exactly like the others.
// It is NOT behind API Gateway: SQS calls it with a batch of jobs that the registrations
// Lambda queued. Sending is separated from registering on purpose - if Resend is slow or
// down, the student's registration has already succeeded and the job simply waits on the
// queue. After 3 failed attempts a job moves to the dead-letter queue instead of looping
// for ever (infra/sqs/email-queue-attributes.json).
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

// Everything that goes into the email is escaped, so a mischievous event title
// cannot inject markup into the message we send out.
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

// The recipient is looked up here, never taken from the queue message or the browser.
// ProjectionExpression asks for the address and the display name ONLY, so the password
// hash is never read into this Lambda - and the IAM role is capped at the same three
// attributes (infra/iam/email-sender-policy.json).
// "name" is a reserved word in DynamoDB, hence the #n alias.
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
    // A missing read permission must not spin the queue: log it and let the caller skip
    console.error(JSON.stringify({ type: 'lookup-failed', table: USERS_TABLE, error: error.name }));
    return null;
  }
}

async function sendOne(job, apiKey, live) {
  const user = await findRecipient(job.userId);

  if (!user || !user.email) {
    // Nothing to send to. Returning normally means this message is DELETED rather than
    // retried: a user who no longer exists will never start existing, so retrying until
    // the message reaches the dead-letter queue would only make noise.
    console.warn(JSON.stringify({ type: 'email.skipped', reason: 'no_recipient', userId: job.userId }));
    return;
  }

  // The event's details travel in the message: this Lambda may read eventhub-users only.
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

  // No real key configured yet (setup-all.sh seeds the placeholder "NOT-SET").
  // The recipient has still been resolved above, so the whole chain is proved except the
  // final HTTPS call. The address itself is never logged.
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
    // 401/403 means the API key is wrong or revoked. That will not fix itself, so
    // retrying three times and filling the dead-letter queue achieves nothing: log it
    // loudly and drop the message. Everything else (429, 5xx, a timeout) is worth a
    // retry, so it is thrown and SQS redelivers it.
    // The response body may carry the provider's own detail, so only the status is logged.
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
