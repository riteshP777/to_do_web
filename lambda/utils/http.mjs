const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'Content-Type': 'application/json'
};

export function response(statusCode, body) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: body === undefined ? '' : JSON.stringify(body)
  };
}

export function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export function parseJsonBody(rawBody) {
  if (!rawBody) return {};
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Body must be a JSON object');
    }
    return parsed;
  } catch {
    throw httpError(400, 'Invalid JSON request body');
  }
}
