const eventService = require('../services/eventService');
const categoryService = require('../services/categoryService');
const { writeAudit } = require('../shared/audit');
const { clientIp } = require('../shared/http');

// Allowed status changes (the event "workflow")
//   draft     -> published, cancelled
//   published -> draft (only if nobody registered), cancelled
//   cancelled -> nothing (final)
const nextStatuses = {
  draft: ['published', 'cancelled'],
  published: ['draft', 'cancelled'],
  cancelled: []
};

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function checkText(value, label, min, max) {
  if (typeof value !== 'string') {
    return `${label} is required.`;
  }
  const length = value.trim().length;
  if (length < min || length > max) {
    return `${label} must contain between ${min} and ${max} characters.`;
  }
  return null;
}

// Checks every editable field. Returns { problem } or { fields } with clean values.
function validateEvent(body) {
  const { title, description, categoryId, venue, startsAt, endsAt, capacity } = body || {};

  const problem = checkText(title, 'Title', 3, 100) ||
    checkText(description, 'Description', 10, 2000) ||
    checkText(venue, 'Venue', 2, 100) ||
    checkText(categoryId, 'Category', 2, 40);
  if (problem) return { problem };

  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return { problem: 'Start and end must be valid dates and times.' };
  }
  if (start <= Date.now()) {
    return { problem: 'The event must start in the future.' };
  }
  if (end <= start) {
    return { problem: 'The end time must be after the start time.' };
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
    return { problem: 'Capacity must be a whole number between 1 and 1000.' };
  }

  return {
    fields: {
      title: title.trim(),
      description: description.trim(),
      categoryId: categoryId.trim(),
      venue: venue.trim(),
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
      capacity
    }
  };
}

// Loads the event and checks that the logged-in user may change it:
// the organiser who created it, or an Admin. Sends 404/403 itself and returns null if not.
async function loadOwnedEvent(req, res) {
  const event = await eventService.findById(req.params.id);
  if (!event) {
    sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
    return null;
  }
  const isOwner = event.organiserId === req.user.id;
  if (!isOwner && req.user.role !== 'Admin') {
    await writeAudit({ action: 'EVENT_ACCESS_DENIED', actorId: req.user.id, targetType: 'event', targetId: event.id, ip: clientIp(req) });
    sendError(res, 403, 'FORBIDDEN', 'You can only manage your own events.');
    return null;
  }
  return event;
}

// GET /api/events/mine  -> 200 my events (all statuses, including drafts)
async function myEvents(req, res, next) {
  try {
    res.status(200).json(await eventService.listByOrganiser(req.user.id));
  } catch (error) {
    next(error);
  }
}

// POST /api/events  { title, description, categoryId, venue, startsAt, endsAt, capacity }  -> 201 draft
async function createEvent(req, res, next) {
  try {
    const { problem, fields } = validateEvent(req.body);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }
    if (!(await categoryService.exists(fields.categoryId))) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Category does not exist.');
    }

    const event = await eventService.createEvent(req.user.id, fields);
    await writeAudit({ action: 'EVENT_CREATED', actorId: req.user.id, targetType: 'event', targetId: event.id, ip: clientIp(req) });
    res.status(201).json(event);
  } catch (error) {
    next(error);
  }
}

// PUT /api/events/:id  (same body as create)  -> 200 updated event. Owner or Admin.
async function updateEvent(req, res, next) {
  try {
    const event = await loadOwnedEvent(req, res);
    if (!event) return;

    if (event.status === 'cancelled') {
      return sendError(res, 409, 'EVENT_CANCELLED', 'A cancelled event cannot be edited.');
    }

    const { problem, fields } = validateEvent(req.body);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }
    if (!(await categoryService.exists(fields.categoryId))) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Category does not exist.');
    }
    // Business rule: cannot remove seats that students already have
    if (fields.capacity < (event.registeredCount || 0)) {
      return sendError(res, 409, 'CAPACITY_TOO_LOW',
        `${event.registeredCount} students are already registered, so capacity cannot be lower than that.`);
    }

    const updated = await eventService.updateEvent(event.id, fields);
    await writeAudit({
      action: 'EVENT_UPDATED', actorId: req.user.id, targetType: 'event', targetId: event.id, ip: clientIp(req),
      details: { adminOverride: event.organiserId !== req.user.id }
    });
    res.status(200).json(updated);
  } catch (error) {
    next(error);
  }
}

// PATCH /api/events/:id/status  { status: "published" | "draft" | "cancelled" }  -> 200. Owner or Admin.
async function changeStatus(req, res, next) {
  try {
    const { status } = req.body || {};
    if (!['draft', 'published', 'cancelled'].includes(status)) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Status must be draft, published or cancelled.');
    }

    const event = await loadOwnedEvent(req, res);
    if (!event) return;

    if (!nextStatuses[event.status].includes(status)) {
      return sendError(res, 409, 'INVALID_STATUS_CHANGE', `A ${event.status} event cannot become ${status}.`);
    }
    if (status === 'published' && Date.parse(event.startsAt) <= Date.now()) {
      return sendError(res, 409, 'EVENT_IN_PAST', 'An event that has already started cannot be published.');
    }
    if (status === 'draft' && (event.registeredCount || 0) > 0) {
      return sendError(res, 409, 'HAS_REGISTRATIONS', 'Students are registered, so the event cannot go back to draft. Cancel it instead.');
    }

    const updated = await eventService.updateEvent(event.id, { status });
    await writeAudit({
      action: `EVENT_${status.toUpperCase()}`, actorId: req.user.id, targetType: 'event', targetId: event.id, ip: clientIp(req),
      details: { from: event.status, adminOverride: event.organiserId !== req.user.id }
    });
    res.status(200).json(updated);
  } catch (error) {
    next(error);
  }
}

// DELETE /api/events/:id  -> 204. Owner or Admin, only if nobody is registered.
async function deleteEvent(req, res, next) {
  try {
    const event = await loadOwnedEvent(req, res);
    if (!event) return;

    const deleted = await eventService.deleteEvent(event.id);
    if (!deleted) {
      return sendError(res, 409, 'HAS_REGISTRATIONS', 'Students are registered for this event. Cancel it instead of deleting it.');
    }

    await writeAudit({
      action: 'EVENT_DELETED', actorId: req.user.id, targetType: 'event', targetId: event.id, ip: clientIp(req),
      details: { title: event.title, adminOverride: event.organiserId !== req.user.id }
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

module.exports = { myEvents, createEvent, updateEvent, changeStatus, deleteEvent };
