/** An error whose message is safe and useful to show to the person using the app. */
export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'error') { super(message); }
}
export const badRequest = (m: string) => new AppError(400, m, 'bad_request');
export const forbidden = (m = 'Your role does not allow this action.') => new AppError(403, m, 'forbidden');
export const notFound = (m = 'Not found.') => new AppError(404, m, 'not_found');
export const conflict = (m: string) => new AppError(409, m, 'conflict');
