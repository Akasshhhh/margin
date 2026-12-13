// Mirrors shared/types.ts. Keep in sync with the API contract.
export type ApiError = { error: string; code?: string };

export type AuthUser = { id: string; email: string };

export type DocumentStatus = "processing" | "ready" | "failed" | "none";

export type DocumentSummary = {
  id: string;
  name: string;
  createdAt: string;
  status: DocumentStatus;
  activeVersion: number | null;
  versionCount: number;
  pageCount: number | null;
  error: string | null;
  warnings: string[];
};

export type Citation = {
  chunkId: string;
  documentId: string;
  documentName: string;
  page: number;
  quote: string;
};

export type PendingDocument = { id: string; name: string };

export type ChatRequest = {
  question: string;
  /** null/omitted = the whole library; an array restricts the question to those documents. */
  documentIds?: string[] | null;
  conversationId?: string | null;
};

export type ChatAnswered = {
  status: "answered";
  /** "clarify" is a conversational reply, not a document answer and not a miss. */
  kind: "answer" | "clarify" | "refusal";
  conversationId: string;
  answer: string;
  citations: Citation[];
  refused: boolean;
  excludedDocuments?: PendingDocument[];
};

export type ChatIndexing = {
  status: "indexing";
  pendingDocuments: PendingDocument[];
  retryAfterMs: number;
  failed?: boolean;
};

export type ChatResponse = ChatAnswered | ChatIndexing;

export type ConversationSummary = {
  id: string;
  title: string;
  documentIds: string[] | null;
  documentNames: string[];
  scope: "all" | "document";
  createdAt: string;
  updatedAt: string;
  messageCount: number;
};

export type ConversationDetail = {
  id: string;
  documentIds: string[] | null;
  documentNames: string[];
  scope: "all" | "document";
  createdAt: string;
};

export type MessageRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
};
