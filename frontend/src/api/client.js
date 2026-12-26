const TOKEN_KEY = 'calsync_auth_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiRequest(path, { method = 'GET', body = null, token = null } = {}) {
  const authToken = token ?? getStoredToken();
  const headers = {};
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Ошибка сервера' };
  }

  if (!response.ok) {
    const err = new Error(data.error || `Ошибка HTTP ${response.status}`);
    err.status = response.status;
    err.code = data.code;
    throw err;
  }

  return data;
}
