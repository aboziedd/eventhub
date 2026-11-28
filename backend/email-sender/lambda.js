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
const EVENTS_TABLE = process.env.EVENTS_TABLE;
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

async function lookup(table, id) {
  try {
    const result = await db.send(new GetCommand({ TableName: table, Key: { id } }));
    return result.Item || null;
  } catch (error) {
    // A missing read permission must not spin the queue: log it and let the caller skip
    console.error(JSON.stringify({ type: 'lookup-failed', table, error: error.name }));
    return null;
  }
}

async function sendOne(job, apiKey) {
  const user = await lookup(USERS_TABLE, job.userId);
  const event = await lookup(EVENTS_TABLE, job.eventId);

  if (!user || !user.email) {
    // Nothing to send to. Not an error: the job is dropped rather than retried for ever.
    console.warn(JSON.stringify({ type: 'email.skipped', reason: 'no_recipient', userId: job.userId }));
    return;
  }

  const title = event ? event.title : 'your event';
  const subject = `Your EventHub ticket: ${title}`;
  const html = `
    <p>Hello ${escapeHtml(job.name || 'there')},</p>
    <p>You are registered for <strong>${escapeHtml(title)}</strong>.</p>
    <p>Your ticket code is <strong>${escapeHtml(job.ticketCode)}</strong>.
       Show it at the door to be checked in.</p>
    ${event ? `<p>${escapeHtml(event.venue)} &middot; ${escapeHtml(event.startsAt)}</p>` : ''}
    <p>See you there,<br>EventHub</p>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [user.email], subject, html })
  });

  if (!response.ok) {
    // Thrown so this one message is retried, and lands in the DLQ if it keeps failing.
    // The body may contain the provider's own detail, so only the status is logged.
    throw new Error(`Resend answered ${response.status}`);
  }
  console.log(JSON.stringify({ type: 'email.sent', eventId: job.eventId, userId: job.userId }));
}

exports.handler = async (event) => {
  const apiKey = await getApiKey();
  const batchItemFailures = [];

  // No real key configured yet (setup-all.sh seeds the placeholder "NOT-SET").
  // The pipeline is still proved end to end: the message is consumed and logged.
  const live = apiKey && apiKey !== 'NOT-SET';

  for (const record of event.Records || []) {
    try {
      const job = JSON.parse(record.body);
      if (!live) {
        console.log(JSON.stringify({
          type: 'email.skipped', reason: 'no_api_key',
          eventId: job.eventId, userId: job.userId
        }));
        continue;
      }
      await sendOne(job, apiKey);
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
