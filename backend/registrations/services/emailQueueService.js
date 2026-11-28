// Puts a "send the confirmation email" job on the SQS queue.
// Errors are logged and ignored, so a registration never fails because of the email.
// The message has no email address: the email-sender Lambda looks it up itself.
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
