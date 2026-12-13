// Authoritative API contract. Keep web/src/lib/types.ts in sync.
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
  /** Documents skipped because they are mid-reindex (all-documents scope). */
  excludedDocuments?: PendingDocument[];
};

/** The scope is blocked by a document that is still indexing. Nothing was persisted. */
export type ChatIndexing = {
  status: "indexing";
  pendingDocuments: PendingDocument[];
  /** 0 means stop polling and show the failure with a retry action. */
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
