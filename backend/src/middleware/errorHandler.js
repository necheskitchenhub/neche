import multer from 'multer';
import { ApiError, notFound } from '../utils/errors.js';

export function notFoundHandler(req, res, next) {
  return next(notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

// Central error handler. ApiError carries its own status; known infrastructure
// errors are mapped; everything else is a logged 500 (message hidden in prod).
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // If the response already started (client abort, timeout, streaming), we cannot
  // send a new body; just close the connection.
  if (res.headersSent) {
    return next(err);
  }
  if (err instanceof ApiError) {
    const body = { error: err.message };
    if (err.details !== undefined) body.details = err.details;
    return res.status(err.status).json(body);
  }
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 5MB or smaller' : 'Upload failed' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  if (err?.code === '23505') {
    return res.status(409).json({ error: 'A record with the same unique value already exists' });
  }
  if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 600) {
    return res.status(err.status).json({ error: err.message || 'Request failed' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
}
