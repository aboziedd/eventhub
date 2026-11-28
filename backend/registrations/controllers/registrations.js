// S3 Registration & Ticketing: turns HTTP requests into service calls and
// the answers into the shapes agreed in docs/api-contract.md.
const service = require('../services/registrationService');
const emailQueue = require('../services/emailQueueService');
const { writeAudit } = require('../shared/audit');
const { clientIp } = require('../shared/http');

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const TICKET = /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/;

function fail(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

// What a student is allowed to see about their own ticket.
// Built field by field so a new column in the table is never leaked by accident.
function ticketView(registration, event) {
  return {
    id: registration.id,
    eventId: registration.eventId,
    ticketCode: registration.ticketCode,
    status: registration.status,
    checkedInAt: registration.checkedInAt,
    createdAt: registration.createdAt,
    event: event ? { id: event.id, title: event.title, startsAt: event.startsAt, venue: event.venue } : null
  };
}

/** POST /api/events/:id/registrations  (Student) */
async function register(req, res, next) {
  try {
    const eventId = req.params.id;
    if (!ID.test(eventId)) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid event id.');

    const result = await service.register(eventId, req.user.id);

    if (!result.ok) {
      const answers = {
        EVENT_NOT_FOUND: [404, 'EVENT_NOT_FOUND', 'Event not found.'],
        // A draft or cancelled event must not be distinguishable from one that does not exist
        EVENT_NOT_PUBLISHED: [404, 'EVENT_NOT_FOUND', 'Event not found.'],
        EVENT_FULL: [409, 'EVENT_FULL', 'This event is fully booked.'],
        ALREADY_REGISTERED: [409, 'ALREADY_REGISTERED', 'You are already registered for this event.']
      };
      const [status, code, message] = answers[result.reason];
      await writeAudit({
        action: 'REGISTRATION_REFUSED', actorId: req.user.id, targetType: 'event',
        targetId: eventId, ip: clientIp(req), details: { reason: result.reason }
      });
      return fail(res, status, code, message);
    }

    await writeAudit({
      action: 'REGISTERED', actorId: req.user.id, targetType: 'event',
      targetId: eventId, ip: clientIp(req), details: { registrationId: result.registration.id }
    });

    const event = await service.findEvent(eventId);

    // Queued, not sent here: a slow or broken email provider must not make the
    // student's registration fail. The email-sender Lambda picks the job up.
    // No email address goes into the message - the sender looks the recipient up itself.
    await emailQueue.queueConfirmation({
      userId: req.user.id,
      eventId,
      ticketCode: result.registration.ticketCode,
      event
    });

    return res.status(201).json(ticketView(result.registration, event));
  } catch (error) {
    return next(error);
  }
}

/** GET /api/registrations/me  (Student) */
async function myTickets(req, res, next) {
  try {
    const registrations = await service.listByUser(req.user.id);
    const tickets = await Promise.all(registrations.map(async (registration) => {
      const event = await service.findEvent(registration.eventId);
      return ticketView(registration, event);
    }));
    return res.status(200).json(tickets);
  } catch (error) {
    return next(error);
  }
}

/** DELETE /api/registrations/:id  (Student, own ticket only) */
async function cancel(req, res, next) {
  try {
    const id = req.params.id;
    if (!ID.test(id)) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid registration id.');

    const result = await service.cancel(id, req.user.id);

    if (!result.ok) {
      if (result.reason === 'NOT_OWNER') {
        // 404, not 403: a student must not learn that someone else's ticket exists
        // (docs/api-contract.md, status code 404).
        await writeAudit({
          action: 'CANCEL_DENIED_NOT_OWNER', actorId: req.user.id, targetType: 'registration',
          targetId: id, ip: clientIp(req), details: {}
        });
        return fail(res, 404, 'REGISTRATION_NOT_FOUND', 'Registration not found.');
      }
      if (result.reason === 'NOT_FOUND') {
        return fail(res, 404, 'REGISTRATION_NOT_FOUND', 'Registration not found.');
      }
      return fail(res, 409, 'REGISTRATION_CONFLICT', 'This registration is not active.');
    }

    await writeAudit({
      action: 'REGISTRATION_CANCELLED', actorId: req.user.id, targetType: 'registration',
      targetId: id, ip: clientIp(req), details: { eventId: result.eventId }
    });
    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
}

/** GET /api/events/:id/registrations  (Organiser of that event, or Admin) */
async function attendees(req, res, next) {
  try {
    const eventId = req.params.id;
    if (!ID.test(eventId)) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid event id.');

    const event = await service.findEvent(eventId);
    if (!event) return fail(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');

    // An Organiser may only see the attendees of an event they own. Admins see any.
    if (req.user.role !== 'Admin' && event.organiserId !== req.user.id) {
      await writeAudit({
        action: 'ATTENDEES_DENIED_NOT_OWNER', actorId: req.user.id, targetType: 'event',
        targetId: eventId, ip: clientIp(req), details: {}
      });
      return fail(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
    }

    const registrations = await service.listByEvent(eventId);
    return res.status(200).json(registrations
      .filter((registration) => registration.status === 'registered')
      .map((registration) => ({
        id: registration.id,
        userId: registration.userId,
        ticketCode: registration.ticketCode,
        checkedInAt: registration.checkedInAt,
        createdAt: registration.createdAt
      })));
  } catch (error) {
    return next(error);
  }
}

/** POST /api/checkin  { ticketCode }  (Organiser of that event, or Admin) */
async function checkIn(req, res, next) {
  try {
    const ticketCode = typeof req.body.ticketCode === 'string'
      ? req.body.ticketCode.trim().toUpperCase() : '';
    if (!TICKET.test(ticketCode)) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Ticket code must look like ABCDE-12345.');
    }

    const registration = await service.findByTicketCode(ticketCode);
    if (!registration) {
      await writeAudit({
        action: 'CHECKIN_UNKNOWN_TICKET', actorId: req.user.id, targetType: 'ticket',
        targetId: null, ip: clientIp(req), details: {}      // the code itself is never logged
      });
      return fail(res, 404, 'TICKET_NOT_FOUND', 'No ticket matches that code.');
    }

    const event = await service.findEvent(registration.eventId);
    if (!event) return fail(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
    if (req.user.role !== 'Admin' && event.organiserId !== req.user.id) {
      await writeAudit({
        action: 'CHECKIN_DENIED_NOT_OWNER', actorId: req.user.id, targetType: 'event',
        targetId: event.id, ip: clientIp(req), details: {}
      });
      return fail(res, 403, 'FORBIDDEN', 'You can only check in attendees of your own events.');
    }

    const result = await service.checkIn(registration.id);
    if (!result.ok) {
      // A ticket works exactly once: a second scan is refused, so one ticket
      // cannot be passed around and reused at the door.
      return fail(res, 409, 'ALREADY_CHECKED_IN', 'This ticket has already been used.');
    }

    await writeAudit({
      action: 'CHECKED_IN', actorId: req.user.id, targetType: 'registration',
      targetId: registration.id, ip: clientIp(req), details: { eventId: event.id }
    });
    return res.status(200).json({
      id: result.registration.id,
      eventId: result.registration.eventId,
      userId: result.registration.userId,
      checkedInAt: result.registration.checkedInAt
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { register, myTickets, cancel, attendees, checkIn };
