/** The longest title a document can have. */
export const MAX_TITLE_LENGTH = 120;

/** The longest text one document can have (about 20 pages). Keeps memory use small. */
export const MAX_DOCUMENT_CHARS = 100_000;

/** How many documents the app keeps at once. */
export const MAX_DOCUMENTS = 20;

/**
 * One chunk: a small piece of a document. The text is exactly the characters from `start` up to
 * (not including) `end` of the document, so we can always point back to where it came from.
 */
export interface Chunk {
  /** 0 for the first chunk, 1 for the second, and so on. */
  index: number;
  text: string;
  /** Where the chunk begins in the document text. */
  start: number;
  /** Where the chunk ends in the document text. */
  end: number;
}

/** The body of POST /api/documents. */
export interface AddDocumentRequest {
  title: string;
  text: string;
}

/** A document without its text: enough for a list. */
export interface DocumentSummary {
  id: string;
  title: string;
  /** How many characters the text has. */
  chars: number;
  chunkCount: number;
  /** When it was added, as an ISO date string. */
  createdAt: string;
}

/** The answer of GET /api/documents. */
export interface DocumentListResponse {
  documents: DocumentSummary[];
}

/** The answer of POST /api/documents. */
export interface DocumentResponse {
  document: DocumentSummary;
}

/** The answer of GET /api/documents/:id. */
export interface DocumentDetailResponse {
  document: DocumentSummary;
  chunks: Chunk[];
}
