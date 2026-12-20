// Operational error with an HTTP status. Throw from controllers/services and
// let middleware/errorHandler.js translate it into a JSON response.
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
    if (details !== undefined) this.details = details;
  }
}
export const badRequest = (m) => new ApiError(400, m);
export const unauthorized = (m = 'Authentication required') => new ApiError(401, m);
export const forbidden = (m = 'Insufficient permissions for this role') => new ApiError(403, m);
export const notFound = (m = 'Not found') => new ApiError(404, m);
export const conflict = (m) => new ApiError(409, m);
