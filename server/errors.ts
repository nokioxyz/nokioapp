export class ApiError extends Error {
  status: number; code: string; details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) { super(message); this.status = status; this.code = code; this.details = details; }
}
export const bad = (m: string, details?: unknown) => new ApiError(400, 'invalid_request', m, details);
export const notFound = (m: string) => new ApiError(404, 'not_found', m);
