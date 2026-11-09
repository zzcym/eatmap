export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${BASE}/api${path}`, {
      credentials: 'same-origin',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('无法连接服务器，请检查网络后重试。', 0);
  }
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    throw new ApiError(data?.error || `请求失败（${response.status}）`, response.status);
  }
  return data;
}

function jsonBody(payload) {
  return { body: JSON.stringify(payload) };
}

export const api = {
  me: () => request('/me'),
  register: (username, password) =>
    request('/register', { method: 'POST', ...jsonBody({ username, password }) }),
  login: (username, password) =>
    request('/login', { method: 'POST', ...jsonBody({ username, password }) }),
  logout: () => request('/logout', { method: 'POST' }),
  markers: (scope) => request(`/markers?scope=${encodeURIComponent(scope)}`),
  groups: () => request('/groups'),
  createGroup: (name) => request('/groups', { method: 'POST', ...jsonBody({ name }) }),
  joinGroup: (id) => request('/groups/join', { method: 'POST', ...jsonBody({ id }) }),
  leaveGroup: (id) => request('/groups/leave', { method: 'POST', ...jsonBody({ id }) }),
  place: (key) => request(`/places/${encodeURIComponent(key)}`),
  saveMarker: (payload) => request('/markers', { method: 'POST', ...jsonBody(payload) }),
  updateMarker: (id, payload) =>
    request(`/markers/${id}`, { method: 'PATCH', ...jsonBody(payload) }),
  deleteMarker: (id) => request(`/markers/${id}`, { method: 'DELETE' }),
  copyMarker: (sourceId) =>
    request('/markers/copy', { method: 'POST', ...jsonBody({ sourceId }) }),
  search: (query, signal, viewport) => {
    const params = new URLSearchParams({ q: query });
    if (viewport && Number.isFinite(viewport.lat) && Number.isFinite(viewport.lng)) {
      params.set('lat', String(viewport.lat));
      params.set('lng', String(viewport.lng));
      if (Number.isFinite(viewport.zoom)) params.set('zoom', String(viewport.zoom));
    }
    return request(`/search?${params.toString()}`, { signal });
  },
  reverse: (lat, lng) =>
    request(`/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`),
};
