// S2b Event Catalogue: the public browse/search/detail endpoints, plus the poster.
const service = require('../services/catalogueService');
const posters = require('../services/posterService');
const { writeAudit } = require('../shared/audit');
const { clientIp } = require('../shared/http');

// Every input is checked against an allow-list before it reaches the database.
// Anything that does not match is rejected with 400 - the query is never "repaired".
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SORTS = ['date', 'title', 'seats'];
const MAX_Q = 100;
const MAX_LIMIT = 50;

function fail(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

/** GET /api/events?q=&category=&date=&sort=&limit=   (public, no login) */
async function list(req, res, next) {
  try {
    const { q, category, date, sort, limit } = req.query;

    if (q !== undefined && (typeof q !== 'string' || q.length > MAX_Q)) {
      return fail(res, 400, 'VALIDATION_ERROR', `Search text must be at most ${MAX_Q} characters.`);
    }
    if (category !== undefined && !ID.test(String(category))) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Invalid category.');
    }
    if (date !== undefined && !ISO_DATE.test(String(date))) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Date must look like 2026-12-10.');
    }
    if (sort !== undefined && !SORTS.includes(String(sort))) {
      return fail(res, 400, 'VALIDATION_ERROR', `Sort must be one of: ${SORTS.join(', ')}.`);
    }
    let max = 20;
    if (limit !== undefined) {
      max = Number(limit);
      if (!Number.isInteger(max) || max < 1 || max > MAX_LIMIT) {
        return fail(res, 400, 'VALIDATION_ERROR', `Limit must be a whole number from 1 to ${MAX_LIMIT}.`);
      }
    }

    const events = await service.search({
      q: q ? String(q).trim() : undefined,
      categoryId: category ? String(category) : undefined,
      date: date ? String(date) : undefined,
      sort: sort ? String(sort) : 'date',
      limit: max
    });
    return res.status(200).json(events);
  } catch (error) {
    return next(error);
  }
}

/** GET /api/events/:id   (public, published events only) */
async function detail(req, res, next) {
  try {
    if (!ID.test(req.params.id)) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid event id.');

    const event = await service.findPublished(req.params.id);
    // A draft gives exactly the same answer as an id that does not exist, so the
    // catalogue cannot be used to discover unpublished events.
    if (!event) return fail(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');

    return res.status(200).json(service.publicView(event));
  } catch (error) {
    return next(error);
  }
}

/** GET /api/categories   (public) */
async function categories(req, res, next) {
  try {
    return res.status(200).json(await service.listCategories());
  } catch (error) {
    return next(error);
  }
}

/** POST /api/events/:id/poster  { dataBase64 }   (Organiser who owns it, or Admin) */
async function uploadPoster(req, res, next) {
  try {
    const eventId = req.params.id;
    if (!ID.test(eventId)) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid event id.');

    const event = await service.findAny(eventId);
    if (!event) return fail(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');

    // An Organiser may only put a poster on an event they own. Admins may on any.
    if (req.user.role !== 'Admin' && event.organiserId !== req.user.id) {
      await writeAudit({
        action: 'POSTER_DENIED_NOT_OWNER', actorId: req.user.id, targetType: 'event',
        targetId: eventId, ip: clientIp(req), details: {}
      });
      return fail(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
    }

    const { dataBase64 } = req.body;
    if (typeof dataBase64 !== 'string' || dataBase64.length === 0) {
      return fail(res, 400, 'VALIDATION_ERROR', 'dataBase64 is required.');
    }

    const result = await posters.upload(eventId, dataBase64);
    if (!result.ok) {
      const answers = {
        NOT_BASE64: 'dataBase64 is not valid base64 data.',
        TOO_LARGE: `The poster must be at most ${posters.MAX_BYTES / 1024 / 1024} MB.`,
        NOT_AN_IMAGE: 'Only PNG and JPEG images are accepted.'
      };
      await writeAudit({
        action: 'POSTER_REJECTED', actorId: req.user.id, targetType: 'event',
        targetId: eventId, ip: clientIp(req), details: { reason: result.reason }
      });
      return fail(res, 400, 'VALIDATION_ERROR', answers[result.reason]);
    }

    await service.setPosterKey(eventId, result.posterKey);
    await writeAudit({
      action: 'POSTER_UPLOADED', actorId: req.user.id, targetType: 'event',
      targetId: eventId, ip: clientIp(req),
      details: { posterKey: result.posterKey, bytes: result.bytes, contentType: result.contentType }
    });

    return res.status(201).json({ posterKey: result.posterKey, contentType: result.contentType });
  } catch (error) {
    return next(error);
  }
}

/** GET /api/events/:id/poster   (public; gives a link that expires) */
async function posterLink(req, res, next) {
  try {
    if (!ID.test(req.params.id)) return fail(res, 400, 'VALIDATION_ERROR', 'Invalid event id.');

    const event = await service.findPublished(req.params.id);
    if (!event || !event.posterKey) {
      return fail(res, 404, 'POSTER_NOT_FOUND', 'This event has no poster.');
    }

    return res.status(200).json({
      url: await posters.linkFor(event.posterKey),
      expiresIn: posters.LINK_SECONDS
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { list, detail, categories, uploadPoster, posterLink };
