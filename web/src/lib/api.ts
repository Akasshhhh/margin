import type {
  ApiError as ApiErrorBody,
  AuthUser,
  ChatRequest,
  ChatResponse,
  ConversationDetail,
  ConversationSummary,
  DocumentSummary,
  MessageRow,
} from "./types";
import { ensureAwake, markAwake, watchSlowRequest } from "./wake";

const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB ?? 15);
export const MAX_UPLOAD_BYTES = (Number.isFinite(MAX_UPLOAD_MB) ? MAX_UPLOAD_MB : 15) * 1024 * 1024;

// Long enough to outlast a free-host wake (about 60s) if the proxy holds the
// connection, so the intended action can finish without a replay.
const DEFAULT_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 90_000;
const CHAT_TIMEOUT_MS = 130_000;
const GATEWAY_STATUSES = new Set([502, 503, 504]);

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Something went wrong. Try again.";
}

const unreachable = () => new ApiError("Can't reach the server. Check that the API is running.", 0);

async function request<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  let lastError: ApiError = unreachable();

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let settled = false;
    const cancelSlowProbe = watchSlowRequest(() => settled);
    let response: Response | null = null;

    try {
      response = await fetch(path, {
        credentials: "same-origin",
        ...init,
        signal: controller.signal,
      });
    } catch {
      lastError = unreachable();
    } finally {
      settled = true;
      clearTimeout(timeout);
      cancelSlowProbe();
    }

    if (response) {
      if (GATEWAY_STATUSES.has(response.status)) {
        lastError = new ApiError(`Request failed (${response.status})`, response.status);
      } else {
        markAwake();
        if (response.status === 204) return undefined as T;
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const body = payload as Partial<ApiErrorBody> | null;
          throw new ApiError(
            body?.error || `Request failed (${response.status})`,
            response.status,
            body?.code,
          );
        }
        return payload as T;
      }
    }

    // Network error, timeout, or a gateway error while waking: wait for health
    // with bounded backoff, then replay the intended request once.
    if (attempt === 0) {
      const awake = await ensureAwake();
      if (awake) continue;
      throw new ApiError(
        "The server is taking longer than usual to wake. Wait a moment and try again.",
        0,
      );
    }
  }

  throw lastError;
}

function jsonBody(value: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  };
}

type UserResponse = { user: AuthUser };

export const api = {
  me: () => request<UserResponse>("/api/auth/me"),

  signup: (email: string, password: string) =>
    request<UserResponse>("/api/auth/signup", jsonBody({ email, password })),

  login: (email: string, password: string) =>
    request<UserResponse>("/api/auth/login", jsonBody({ email, password })),

  logout: () => request<void>("/api/auth/logout", { method: "POST" }),

  listDocuments: () =>
    request<{ documents: DocumentSummary[] }>("/api/documents"),

  uploadDocument: (file: File, documentId?: string) => {
    const form = new FormData();
    form.append("file", file);
    const path = documentId
      ? `/api/documents/${encodeURIComponent(documentId)}/versions`
      : "/api/documents";
    return request<{ document: DocumentSummary }>(
      path,
      { method: "POST", body: form },
      UPLOAD_TIMEOUT_MS,
    );
  },

  documentStatus: (documentId: string) =>
    request<{ document: DocumentSummary }>(
      `/api/documents/${encodeURIComponent(documentId)}/status`,
    ),

  deleteDocument: (documentId: string) =>
    request<void>(`/api/documents/${encodeURIComponent(documentId)}`, {
      method: "DELETE",
    }),

  retryDocument: (documentId: string) =>
    request<{ document: DocumentSummary }>(
      `/api/documents/${encodeURIComponent(documentId)}/retry`,
      { method: "POST" },
    ),

  chat: (body: ChatRequest) =>
    request<ChatResponse>("/api/chat", jsonBody(body), CHAT_TIMEOUT_MS),

  listConversations: () =>
    request<{ conversations: ConversationSummary[] }>("/api/conversations"),

  getConversation: (conversationId: string) =>
    request<{ conversation: ConversationDetail; messages: MessageRow[] }>(
      `/api/conversations/${encodeURIComponent(conversationId)}`,
    ),
};
