import type {
  AddDocumentRequest,
  DocumentDetailResponse,
  DocumentListResponse,
  DocumentResponse,
  SearchRequest,
  SearchResponse,
} from '@citebook/shared';
import { SERVER_URL } from './config';

/** An error with a message that is safe and clear enough to show on screen. */
export class ApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Calls the server and returns its JSON answer. Any problem becomes an ApiError. */
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}${path}`, init);
  } catch {
    throw new ApiError('Could not reach the server. Is it running?');
  }

  if (res.status === 204) return undefined as T; // "done, nothing to send back"
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error?.message ?? 'Something went wrong.');
  return data as T;
}

export const listDocuments = () => call<DocumentListResponse>('/api/documents');

export const getDocument = (id: string) =>
  call<DocumentDetailResponse>(`/api/documents/${encodeURIComponent(id)}`);

export const addDocument = (body: AddDocumentRequest) =>
  call<DocumentResponse>('/api/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const deleteDocument = (id: string) =>
  call<void>(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const searchDocuments = (body: SearchRequest) =>
  call<SearchResponse>('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
