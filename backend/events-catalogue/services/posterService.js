// Event posters in the private S3 bucket POSTERS_BUCKET (eventhub-posters).
// The bucket blocks all public access (infra/setup-all.sh), so nothing is served from S3
// directly: a poster is read through a presigned link that this Lambda signs and that
// expires. That way an poster URL cannot be shared or guessed indefinitely.
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const BUCKET = process.env.POSTERS_BUCKET;
const s3 = new S3Client({ forcePathStyle: true });

const MAX_BYTES = 2 * 1024 * 1024;   // 2 MB
const LINK_SECONDS = 300;            // a poster link is valid for 5 minutes

// The real file type is read from the first bytes of the file, NOT from the name or from
// the Content-Type the caller claims: both of those are supplied by the client and can lie.
// Anything that is not a real PNG or JPEG is refused, so a script cannot be uploaded as
// "poster.png" and later served back to a browser.
function sniffImageType(buffer) {
  if (buffer.length >= 8
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
    return { contentType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  return null;
}

/**
 * Store a poster for one event.
 * @returns {{ok: true, posterKey: string} | {ok: false, reason: string}}
 *   reason: NOT_BASE64 | TOO_LARGE | NOT_AN_IMAGE
 */
async function upload(eventId, dataBase64) {
  let buffer;
  try {
    buffer = Buffer.from(dataBase64, 'base64');
  } catch {
    return { ok: false, reason: 'NOT_BASE64' };
  }
  if (buffer.length === 0) return { ok: false, reason: 'NOT_BASE64' };
  if (buffer.length > MAX_BYTES) return { ok: false, reason: 'TOO_LARGE' };

  const kind = sniffImageType(buffer);
  if (!kind) return { ok: false, reason: 'NOT_AN_IMAGE' };

  // The key is built from the event id, never from the file name the caller sent,
  // so "../" in a file name cannot write outside this event's folder.
  const posterKey = `events/${eventId}/poster.${kind.extension}`;

  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: posterKey,
    Body: buffer,
    ContentType: kind.contentType,
    // Tells a browser to display it, never to run it
    ContentDisposition: 'inline'
  }));

  return { ok: true, posterKey, bytes: buffer.length, contentType: kind.contentType };
}

/** A short-lived link a browser can use to show the poster. */
async function linkFor(posterKey) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: posterKey }),
    { expiresIn: LINK_SECONDS });
}

module.exports = { upload, linkFor, MAX_BYTES, LINK_SECONDS };
