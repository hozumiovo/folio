export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function requestResponse(path: string, options?: RequestInit): Promise<Response> {
  const headers = new Headers(options?.headers);
  headers.set('X-Folio-Language', document.documentElement.lang);
  const response = await fetch(`/api${path}`, { ...options, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error ?? '无法连接工作区，请重试。', response.status);
  }
  return response;
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  return (await requestResponse(path, options)).json() as Promise<T>;
}

export function save<T>(path: string, value: unknown, method = 'PUT') {
  return request<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
}
