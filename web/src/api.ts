export interface Me {
  id: string; phone: string; email: string; type: 'person' | 'business';
  isAdmin: boolean;
  business: { businessName: string; slug: string; category: string; address: string; city: string; latitude: number | null; longitude: number | null } | null;
}

const KEY = 'tousapp.token';
let token = localStorage.getItem(KEY);
export const hasToken = () => Boolean(token);
export function setToken(value: string | null) {
  token = value;
  if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY);
}

/** La app lo usa para volver al ingreso cuando la sesión deja de valer. */
export const session = { expired: () => {} };

async function request(method: string, path: string, body?: object) {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method, body: body && JSON.stringify(body),
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new Error('No pudimos conectarnos. Revisá tu conexión y probá de nuevo.');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && token && !path.startsWith('/auth/')) { setToken(null); session.expired(); }
    throw new Error(data.error ?? 'No pudimos completar el pedido. Probá de nuevo.');
  }
  return response;
}

export const api = {
  get: <T = any>(path: string) => request('GET', path).then((r) => r.json() as Promise<T>),
  post: <T = any>(path: string, body?: object) => request('POST', path, body).then((r) => r.json() as Promise<T>),
  put: <T = any>(path: string, body?: object) => request('PUT', path, body).then((r) => r.json() as Promise<T>),
  patch: <T = any>(path: string, body?: object) => request('PATCH', path, body).then((r) => r.json() as Promise<T>),
  del: (path: string) => request('DELETE', path).then((r) => r.json()),
  /** Descarga archivos que necesitan la sesión (CSV, calendario). */
  async download(path: string, filename: string) {
    const url = URL.createObjectURL(await (await request('GET', path)).blob());
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
