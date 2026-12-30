export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Calls the server. A File or Blob is sent as it is, anything else as JSON. */
export async function api(method, path, body) {
  const raw = body instanceof Blob;
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : {'Content-Type': raw ? 'application/octet-stream' : 'application/json'},
      body: body === undefined || raw ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(raw ? 300_000 : 90_000),
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the journal. Check your connection and try again.');
  }
  if (response.ok) return response.status === 204 ? null : response.json();
  const detail = await response.json().then((d) => d.detail, () => null);
  if (response.status === 401 && !['/login', '/setup'].includes(path)) dispatchEvent(new Event('logged-out'));
  throw new ApiError(response.status, typeof detail === 'string' ? detail : 'Something went wrong on the server. Try again in a minute.');
}
