// Puts a "send the confirmation email" job on the SQS queue.
// The registration itself must never fail because the email system is down,
// so every error here is logged and swallowed (see controllers/registrations.js).
//
// The message deliberately carries NO email address. The email-sender Lambda looks the
// recipient up itself, so an address never travels through the browser or the queue.
// It does carry the event's display fields, because this Lambda has already read the
// event and the email-sender's IAM role may read eventhub-users and nothing else
// (infra/iam/email-sender-policy.json).
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');

const sqs = new SQSClient({});
const QUEUE_URL = process.env.EMAIL_QUEUE_URL;

async function queueConfirmation({ userId, eventId, ticketCode, event }) {
  if (!QUEUE_URL) {
    console.warn(JSON.stringify({ type: 'email-queue-skipped', reason: 'EMAIL_QUEUE_URL not set' }));
    return false;
  }
  try {
    await sqs.send(new SendMessageCommand({
      QueueUrl: QUEUE_URL,
      MessageBody: JSON.stringify({
        type: 'registration-confirmation',
        userId,
        eventId,
        ticketCode,
        eventTitle: event ? event.title : null,
        eventVenue: event ? event.venue : null,
        eventStartsAt: event ? event.startsAt : null
      })
    }));
    console.log(JSON.stringify({ type: 'email-queued', eventId, userId }));
    return true;
  } catch (error) {
    console.error(JSON.stringify({ type: 'email-queue-failed', error: error.name }));
    return false;
  }
}

module.exports = { queueConfirmation };
