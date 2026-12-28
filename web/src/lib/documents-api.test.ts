import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  addDocument,
  deleteDocument,
  getDocument,
  listDocuments,
  searchDocuments,
} from './documents-api';

const fetchMock = vi.fn();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('documents api', () => {
  it('lists documents', async () => {
    fetchMock.mockResolvedValue(json(200, { documents: [] }));

    expect(await listDocuments()).toEqual({ documents: [] });
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/documents$/);
  });

  it('adds a document with a JSON body', async () => {
    fetchMock.mockResolvedValue(json(201, { document: { id: '1' } }));

    await addDocument({ title: 'Notes', text: 'hello' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/documents$/);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ title: 'Notes', text: 'hello' });
  });

  it('searches with a JSON body', async () => {
    fetchMock.mockResolvedValue(json(200, { query: 'cats', hits: [] }));

    await searchDocuments({ query: 'cats', limit: 2 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/search$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ query: 'cats', limit: 2 });
  });

  it('encodes the id in the address, so an odd id cannot change the path', async () => {
    fetchMock.mockResolvedValue(json(200, { document: {}, chunks: [] }));

    await getDocument('a/b?c');

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/documents\/a%2Fb%3Fc$/);
  });

  it('deletes a document, and copes with the empty answer', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(deleteDocument('1')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  });

  it("throws the server's explanation when it refuses", async () => {
    fetchMock.mockResolvedValue(json(409, { error: { message: 'Delete one first.' } }));

    await expect(addDocument({ title: 'a', text: 'b' })).rejects.toThrow('Delete one first.');
  });

  it('still throws a plain message when the refusal is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('Bad gateway', { status: 502 }));

    await expect(listDocuments()).rejects.toThrow('Something went wrong.');
  });

  it('says so when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await listDocuments().catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toMatch(/could not reach the server/i);
  });
});
