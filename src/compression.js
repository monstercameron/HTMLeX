import { brotliCompress, constants, gzip } from 'node:zlib';
import { promisify } from 'node:util';

const DEFAULT_THRESHOLD_BYTES = 1024;
const MAX_BYTES = 8 * 1024 * 1024;
const MIME_TYPES = /^(?:text\/(?:html|css|javascript|plain)|application\/(?:javascript|json|xml|xhtml\+xml))(?:;|$)/iu;
const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

function parseQuality(value) {
  const quality = Number(value);
  return Number.isFinite(quality) && quality >= 0 && quality <= 1 ? quality : 0;
}

function parseAcceptEncoding(value) {
  const qualities = new Map();
  for (const entry of String(value || '').split(',')) {
    const [rawName, ...parameters] = entry.trim().toLowerCase().split(';');
    if (!rawName) continue;
    const qualityParameter = parameters.find(parameter => /^\s*q\s*=/u.test(parameter));
    const quality = qualityParameter ? parseQuality(qualityParameter.split('=')[1].trim()) : 1;
    qualities.set(rawName.trim(), quality);
  }
  return qualities;
}

function getQuality(qualities, encoding) {
  if (qualities.has(encoding)) return qualities.get(encoding);
  if (qualities.has('*')) return qualities.get('*');
  return encoding === 'identity' ? 1 : 0;
}

function selectEncoding(header, bodyLength, threshold) {
  const qualities = parseAcceptEncoding(header);
  const candidates = [
    ['br', getQuality(qualities, 'br')],
    ['gzip', getQuality(qualities, 'gzip')],
  ].filter(([, quality]) => quality > 0).sort((left, right) => right[1] - left[1]);
  if (qualities.has('identity') && getQuality(qualities, 'identity') > 0) {
    candidates.push(['identity', getQuality(qualities, 'identity')]);
    candidates.sort((left, right) => right[1] - left[1]);
  }
  if (candidates.length && bodyLength >= threshold) return candidates[0][0];
  return getQuality(qualities, 'identity') > 0 ? 'identity' : null;
}

function mergeVary(res) {
  const current = res.getHeader('Vary');
  const values = (Array.isArray(current) ? current : String(current || '').split(','))
    .map(value => String(value).trim()).filter(Boolean);
  if (values.some(value => value.toLowerCase() === '*')) return;
  if (!values.some(value => value.toLowerCase() === 'accept-encoding')) values.push('Accept-Encoding');
  res.setHeader('Vary', values.join(', '));
}

function eligible(req, res) {
  if (res.statusCode !== 200 || req.headers.range || res.getHeader('Content-Range')) return false;
  if (req.headers.cookie || req.headers.authorization || res.getHeader('Set-Cookie')) return false;
  const cacheControl = String(res.getHeader('Cache-Control') || '');
  return !/(?:^|,)\s*(?:private|no-store|no-transform)\b/iu.test(cacheControl);
}

function toBuffer(chunk, encoding) {
  if (chunk == null || typeof chunk === 'function') return Buffer.alloc(0);
  if (Buffer.isBuffer(chunk)) return chunk;
  return Buffer.from(chunk, typeof encoding === 'string' ? encoding : undefined);
}

// express.static writes files in chunks. Only this known, bounded source can
// be collected. All application write() calls retain native backpressure.
const staticAsset = Symbol('staticAsset');

export function markStaticAsset(res) {
  res[staticAsset] = true;
}

/** Negotiates complete public responses while leaving live streams untouched. */
export function compressionMiddleware(options = {}) {
  const threshold = Number.isSafeInteger(options.thresholdBytes) && options.thresholdBytes >= 0
    ? options.thresholdBytes
    : DEFAULT_THRESHOLD_BYTES;
  return (req, res, next) => {
    if (options.enabled !== true || !['GET', 'HEAD'].includes(req.method)) return next();
    const write = res.write;
    const end = res.end;
    const accept = req.headers['accept-encoding'];
    const chunks = [];
    let size = 0;

    function representation() {
      if (res.headersSent || res.getHeader('Content-Encoding')) return 'identity';
      if (res.statusCode === 304) {
        mergeVary(res);
        return 'identity';
      }
      if (!MIME_TYPES.test(String(res.getHeader('Content-Type') || ''))) return 'identity';
      mergeVary(res);
      const length = Number(res.getHeader('Content-Length'));
      if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_BYTES || !eligible(req, res)) {
        return 'identity';
      }
      return selectEncoding(accept, length, threshold);
    }

    res.write = function writeAsset(chunk, encoding, callback) {
      if (!res[staticAsset] || (!size && representation() === 'identity')) {
        res.write = write;
        res.end = end;
        return write.call(this, chunk, encoding, callback);
      }
      const buffer = toBuffer(chunk, encoding);
      size += buffer.length;
      if (size > Number(res.getHeader('Content-Length')) || size > MAX_BYTES) {
        res.destroy(new Error('static response exceeds declared size'));
        return false;
      }
      if (buffer.length) chunks.push(buffer);
      const done = typeof encoding === 'function' ? encoding : callback;
      if (done) queueMicrotask(done);
      return true;
    };

    res.end = function endBody(chunk, encoding, callback) {
      const coding = representation();
      if (coding === 'identity') return end.call(this, chunk, encoding, callback);
      const done = typeof chunk === 'function' ? chunk : typeof encoding === 'function' ? encoding : callback;
      const length = Number(res.getHeader('Content-Length'));
      res.removeHeader('Content-Length');
      if (!coding) {
        res.statusCode = 406;
        res.removeHeader('ETag');
        return end.call(this, '', done);
      }

      // Express evaluates freshness before end(). Weak validators remain
      // valid across equivalent codings, strong byte validators do not.
      if (!String(res.getHeader('ETag') || '').startsWith('W/')) res.removeHeader('ETag');
      res.removeHeader('Content-MD5');
      res.removeHeader('Accept-Ranges');
      res.setHeader('Content-Encoding', coding);
      if (req.method === 'HEAD') return end.call(this, undefined, done);
      const last = toBuffer(chunk, encoding);
      if (size + last.length !== length) {
        res.destroy(new Error('compressed response length mismatch'));
        return this;
      }
      if (last.length) chunks.push(last);
      const body = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, length);
      chunks.length = 0;
      const encoded = coding === 'br'
        ? brotliAsync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
        : gzipAsync(body, { level: 6 });
      encoded.then(bytes => {
        if (res.destroyed) return;
        res.setHeader('Content-Length', bytes.length);
        end.call(this, bytes, done);
      }).catch(error => res.destroy(error));
      return this;
    };
    return next();
  };
}
