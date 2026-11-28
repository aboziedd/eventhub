// Puts a "send the confirmation email" job on the SQS queue.
// The registration itself must never fail because the email system is down,
// so every error here is logged and swallowed (see controllers/registrations.js).
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');

const sqs = new SQSClient({});
const QUEUE_URL = process.env.EMAIL_QUEUE_URL;

async function queueConfirmation({ userId, name, eventId, ticketCode }) {
  if (!QUEUE_URL) {
    console.warn(JSON.stringify({ type: 'email-queue-skipped', reason: 'EMAIL_QUEUE_URL not set' }));
    return false;
  }
  try {
    await sqs.send(new SendMessageCommand({
      QueueUrl: QUEUE_URL,
      MessageBody: JSON.stringify({ type: 'registration-confirmation', userId, name, eventId, ticketCode })
    }));
    console.log(JSON.stringify({ type: 'email-queued', eventId, userId }));
    return true;
  } catch (error) {
    console.error(JSON.stringify({ type: 'email-queue-failed', error: error.name }));
    return false;
  }
}

module.exports = { queueConfirmation };
