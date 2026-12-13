"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ApiError,
  api,
  errorMessage,
  isUnauthorized,
  MAX_UPLOAD_BYTES,
} from "@/lib/api";
import type {
  ChatAnswered,
  ChatIndexing,
  Citation,
  ConversationSummary,
  DocumentSummary,
  PendingDocument,
} from "@/lib/types";
import Link from "next/link";
import { DocIcon, Spinner } from "./spinner";

type Status = DocumentSummary["status"];

const STATUS_LABEL: Record<Status, string> = {
  ready: "ready",
  processing: "indexing",
  failed: "failed",
  none: "no version",
};

const STATUS_CLASS: Record<Status, string> = {
  ready: "status-ready",
  processing: "status-processing",
  failed: "status-failed",
  none: "status-none",
};

/** Where the question stands while it waits on a reindex. */
type Wait =
  | { kind: "indexing"; pending: PendingDocument[] }
  | { kind: "failed"; pending: PendingDocument[] }
  | { kind: "slow"; pending: PendingDocument[] };

type Turn =
  | { role: "user"; content: string }
  | { role: "assistant"; answered: ChatAnswered }
  | {
      role: "wait";
      wait: Wait;
      question: string;
      documentIds: string[] | null;
      conversationId: string | null;
    };

const POLL_MS = 2000;
const SLOW_AFTER_MS = 120_000;
const SOURCES_KEY = "margin.sources";

function readRememberedSources(): string[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SOURCES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
}

function rememberSources(ids: string[] | null): void {
  if (typeof window === "undefined") return;
  try {
    if (ids === null) window.localStorage.removeItem(SOURCES_KEY);
    else window.localStorage.setItem(SOURCES_KEY, JSON.stringify(ids));
  } catch {
    /* storage can be unavailable; the filter still works for this session */
  }
}
// One inset for everything inside the conversation column: the header, the
// question and answer text, the sources rows, the refusal box, the composer.
// Shared so every block keeps the same left and right edges; the column itself
// fills its grid track, with no measure cap and no spare width on the right.
const PANE = "w-full px-6";

function nowMs(): number {
  return Date.now();
}

function validateFile(file: File): string | null {
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return "That file is not a PDF. Choose a .pdf file.";
  if (file.size === 0) return "That PDF is empty.";
  if (file.size > MAX_UPLOAD_BYTES) {
    return `That PDF is larger than ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`;
  }
  return null;
}

function isAskable(document: DocumentSummary): boolean {
  return document.status === "ready" || document.status === "processing";
}

/** "3m", "4h", "2d" for the chat list; empty when the timestamp is unreadable. */
function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor((Date.now() - then) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 60 * 24 * 7) return `${Math.floor(minutes / (60 * 24))}d`;
  return new Date(then).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function StatusMark({
  status,
  className = "",
}: {
  status: Status;
  className?: string;
}) {
  return (
    <span className={`status-mark ${STATUS_CLASS[status]} ${className}`}>
      {status === "processing" && <Spinner className="h-2.5 w-2.5" />}
      {STATUS_LABEL[status]}
    </span>
  );
}

/** A source, opened from a citation row or the evidence rail. */
function CitationDrawer({
  citation,
  onClose,
}: {
  citation: Citation;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      // Focus trap: keep Tab inside the panel while it is open.
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close source panel"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-ink/35"
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="citation-heading"
        className="absolute inset-y-0 right-0 flex w-full max-w-[29rem] flex-col border-l border-ink bg-surface"
      >
        <div className="flex items-center justify-between border-b border-rule px-5 py-3">
          <h2 id="citation-heading" className="panel-title">
            Source
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-quiet min-h-10 min-w-10 px-2 py-1"
            onClick={onClose}
            aria-label="Close source panel"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="m6 6 12 12M18 6 6 18"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            <span className="text-xs">Esc</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="flex items-baseline gap-3 border-b border-rule pb-4">
            <span className="font-mono text-3xl leading-none text-accent tabular-nums">
              {String(citation.page).padStart(2, "0")}
            </span>
            <span className="type-meta">page</span>
          </div>
          <h3 className="mt-4 flex items-start gap-2 font-serif text-[1.35rem] leading-snug">
            <DocIcon className="mt-1.5 h-4 w-4 shrink-0 text-ink-faint" />
            {citation.documentName}
          </h3>
          <figure className="mt-6">
            <blockquote className="quote-rule font-serif text-[1.05rem] leading-7 text-ink">
              {citation.quote}
            </blockquote>
            <figcaption className="type-meta mt-4">
              Stored excerpt, quoted exactly as it was when the answer was
              written.
            </figcaption>
          </figure>
        </div>
      </aside>
    </div>
  );
}

function CitationMark({
  citation,
  index,
  onOpen,
}: {
  citation: Citation;
  index: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open source ${index + 1}: ${citation.documentName}, page ${citation.page}`}
      className="group flex w-full items-baseline gap-3 border-t border-rule py-2 text-left transition-colors hover:bg-sunken/60 focus-visible:bg-sunken/60"
    >
      <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-accent">
        {index + 1}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-serif text-sm leading-snug text-ink">
          {citation.documentName}
        </span>
        <span className="type-meta mt-0.5 block truncate">{citation.quote}</span>
      </span>
      <span className="type-meta shrink-0 !text-ink-soft">p.{citation.page}</span>
    </button>
  );
}

export function Workspace() {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [documentsError, setDocumentsError] = useState("");
  const [sourceIds, setSourceIds] = useState<string[] | null>(readRememberedSources);

  const [messages, setMessages] = useState<Turn[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [showAllChats, setShowAllChats] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [chatError, setChatError] = useState("");
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);
  // 980–1180px only: the documents/evidence rail as an overlay.
  const [panelOpen, setPanelOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [actionError, setActionError] = useState("");
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panelButtonRef = useRef<HTMLButtonElement>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptStart = useRef(0);
  // Guards against a selection change mid-wait resuming a stale question.
  const waitToken = useRef(0);
  // The document we just uploaded: when it turns ready, hand the composer back.
  const awaitingReady = useRef<string | null>(null);

  const sourceDocuments =
    sourceIds === null
      ? null
      : (documents?.filter((document) => sourceIds.includes(document.id)) ?? []);
  const selected = sourceDocuments?.length === 1 ? sourceDocuments[0] : null;
  const askable = documents?.filter(isAskable) ?? [];
  const hasDocuments = (documents?.length ?? 0) > 0;
  const canAsk =
    sourceIds === null ? askable.length > 0 : (sourceDocuments?.length ?? 0) > 0;

  // The freshly uploaded document became ready: focus the composer and
  // offer a first question. Never send anything on the user's behalf.
  const handOverToComposer = useCallback((list: DocumentSummary[]) => {
    const waiting = awaitingReady.current;
    if (!waiting) return;
    const document = list.find((entry) => entry.id === waiting);
    if (!document || document.status === "processing") return;
    awaitingReady.current = null;
    if (document.status === "ready") {
      setSuggestion("What is this document about?");
      inputRef.current?.focus();
    }
  }, []);

  const loadDocuments = useCallback(async () => {
    try {
      const response = await api.listDocuments();
      setDocuments(response.documents);
      setDocumentsError("");
      handOverToComposer(response.documents);
      return response.documents;
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return null;
      }
      setDocumentsError(errorMessage(err));
      return null;
    }
  }, [handOverToComposer]);

  useEffect(() => {
    let active = true;
    api
      .listDocuments()
      .then((response) => {
        if (!active) return;
        setDocuments(response.documents);
        setDocumentsError("");
        handOverToComposer(response.documents);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isUnauthorized(err)) {
          window.location.replace("/login");
          return;
        }
        setDocumentsError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [handOverToComposer]);

  const loadConversations = useCallback(async () => {
    try {
      const response = await api.listConversations();
      setConversations(response.conversations);
    } catch (err) {
      if (isUnauthorized(err)) window.location.replace("/login");
      // A missing history is not worth an error banner; the next refresh retries.
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listConversations()
      .then((response) => {
        if (active) setConversations(response.conversations);
      })
      .catch((err: unknown) => {
        // A missing history is not worth a banner; the next refresh retries.
        if (active && isUnauthorized(err)) window.location.replace("/login");
      });
    return () => {
      active = false;
    };
  }, []);

  const anyProcessing =
    documents?.some((document) => document.status === "processing") ?? false;

  // Poll the rail while anything is indexing (2s).
  useEffect(() => {
    if (!anyProcessing) return;
    const timer = setInterval(() => {
      void loadDocuments();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [anyProcessing, loadDocuments]);

  // The URL names the conversation: a new thread becomes /c/<id> as soon as
  // the server assigns one, without a navigation that would remount the app.
  useEffect(() => {
    if (!conversationId) return;
    const target = `/c/${conversationId}`;
    if (window.location.pathname !== target) {
      window.history.replaceState({ path: target }, "", target);
    }
  }, [conversationId]);

  useEffect(() => {
    if (messages.length === 0 && !pending) return;
    // Instant, not smooth: opening a saved conversation must land on the newest
    // message, and a smooth animation can be overtaken by the citations render.
    // One frame later: citations and source rows change the height, and
    // scrolling before they lay out leaves the newest line under the composer.
    const frame = requestAnimationFrame(() => {
      const scroller = scrollRef.current;
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [messages.length, pending, conversationId]);

  useEffect(
    () => () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    },
    [],
  );

  const openCitation = useCallback((citation: Citation) => {
    setSelectedCitation(citation);
    setPanelOpen(false);
  }, []);

  const closeCitation = useCallback(() => setSelectedCitation(null), []);

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    panelButtonRef.current?.focus();
  }, []);

  // Overlay panel (980–1180px): Escape and outside click close it, Tab stays
  // inside it, and focus returns to the button that opened it.
  useEffect(() => {
    if (!panelOpen) return;
    const panel = panelRef.current;
    if (!panel) return;
    const focusable = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]):not(.sr-only), select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
    focusable()[0]?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closePanel();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panel.contains(target) || panelButtonRef.current?.contains(target)) {
        return;
      }
      setPanelOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [panelOpen, closePanel]);

  const resetConversation = useCallback(() => {
    waitToken.current += 1;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    setMessages([]);
    setConversationId(null);
    setChatError("");
    setPending(false);
    setSuggestion(null);
    setSelectedCitation(null);
  }, []);

  function setSources(next: string[] | null) {
    awaitingReady.current = null;
    setSourceIds(next);
    rememberSources(next);
    setQuestion("");
    inputRef.current?.focus();
  }

  /** Rail rows and mobile chips toggle one document in the current filter. */
  function toggleSource(id: string) {
    // From "All documents", picking one means "just this one".
    if (sourceIds === null) {
      setSources([id]);
      return;
    }
    const next = sourceIds.includes(id)
      ? sourceIds.filter((entry) => entry !== id)
      : [...sourceIds, id];
    const all = documents?.map((document) => document.id) ?? [];
    if (all.length > 0 && next.length === all.length) setSources(null);
    else setSources(next);
  }

  function newChat() {
    resetConversation();
    setQuestion("");
    applyUrl("/", "push");
    inputRef.current?.focus();
  }

  function applyUrl(path: string, mode: "push" | "replace" = "push"): void {
    if (typeof window === "undefined") return;
    if (window.location.pathname === path) return;
    if (mode === "push") window.history.pushState({ path }, "", path);
    else window.history.replaceState({ path }, "", path);
  }

  /** Open a stored conversation from its id: messages, scope and URL. */
  async function loadConversation(id: string, opts: { push?: boolean } = {}): Promise<void> {
      resetConversation();
      setQuestion("");
      setLoadingConversation(true);
      try {
        const response = await api.getConversation(id);
        setSourceIds(response.conversation.documentIds);
        rememberSources(response.conversation.documentIds);
        setConversationId(id);
        setMessages(
          response.messages.map((message): Turn =>
            message.role === "assistant"
              ? {
                  role: "assistant",
                  answered: {
                    status: "answered",
                    kind:
                      message.citations.length > 0
                        ? "answer"
                        : /^I couldn.t find this in your documents\.?$/i.test(message.content.trim())
                          ? "refusal"
                          : "clarify",
                    conversationId: id,
                    answer: message.content,
                    citations: message.citations,
                    refused:
                      message.citations.length === 0 &&
                      /^I couldn.t find this in your documents\.?$/i.test(message.content.trim()),
                  },
                }
              : { role: "user", content: message.content },
          ),
        );
        if (response.messages.some((m) => m.citations.length > 0)) setPanelOpen(true);
        applyUrl(`/c/${id}`, opts.push ? "push" : "replace");
        inputRef.current?.focus();
      } catch (err) {
        if (isUnauthorized(err)) {
          window.location.replace("/login");
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setChatError("That conversation no longer exists.");
          applyUrl("/", "replace");
          return;
        }
        setChatError(errorMessage(err));
      } finally {
        setLoadingConversation(false);
      }
  }

  // Direct visit to /c/<id>, and Back/Forward between chats.
  useEffect(() => {
    const read = () => {
      const match = window.location.pathname.match(/^\/c\/([^/]+)$/);
      return match ? decodeURIComponent(match[1]) : null;
    };
    const initial = read();
    if (initial) queueMicrotask(() => void loadConversation(initial));
    const onPop = () => {
      const id = read();
      if (id) void loadConversation(id);
      else resetConversation();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function uploadFile(file: File) {
    if (uploading) return;
    const invalid = validateFile(file);
    setUploadError(invalid ?? "");
    if (invalid) return;

    setUploading(true);
    setActionError("");
    try {
      const response = await api.uploadDocument(file);
      const uploaded = response.document;
      setDocuments((previous) =>
        previous
          ? [uploaded, ...previous.filter((entry) => entry.id !== uploaded.id)]
          : [uploaded],
      );
      // Step 2: the new document is the selection, so the pane shows its
      // indexing state instead of a chat scoped to something older.
      resetConversation();
      setSourceIds([uploaded.id]);
      rememberSources([uploaded.id]);
      awaitingReady.current = uploaded.id;
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setUploadError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (file) void uploadFile(file);
  }

  function acceptDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    if (file) void uploadFile(file);
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragOver(true);
  }

  function onDragLeave() {
    setDragOver(false);
  }

  async function retryDocument(id: string) {
    setRetryingId(id);
    setActionError("");
    try {
      const response = await api.retryDocument(id);
      setDocuments((previous) =>
        previous
          ? previous.map((entry) => (entry.id === id ? response.document : entry))
          : previous,
      );
      awaitingReady.current = id;
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setActionError(errorMessage(err));
    } finally {
      setRetryingId(null);
    }
  }

  async function deleteDocument(document: DocumentSummary) {
    setActionError("");
    try {
      await api.deleteDocument(document.id);
      setDocuments((previous) =>
        previous ? previous.filter((entry) => entry.id !== document.id) : previous,
      );
      if (sourceIds && sourceIds.includes(document.id)) {
        const next = sourceIds.filter((entry) => entry !== document.id);
        setSourceIds(next);
        rememberSources(next.length === 0 ? null : next);
      }
      setConfirmDeleteId(null);
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setActionError(errorMessage(err));
    }
  }

  /** A destructive confirmation, rendered as its own full-width bar. */
  function confirmBar(document: DocumentSummary): ReactNode {
    if (confirmDeleteId !== document.id) return null;
    return (
      <>
        <button
          type="button"
          className="btn btn-danger min-h-9 px-2 py-0.5 text-[11px]"
          onClick={() => void deleteDocument(document)}
        >
          Delete
        </button>
        <button
          type="button"
          className="btn btn-quiet min-h-9 px-2 py-0.5 text-[11px]"
          onClick={() => setConfirmDeleteId(null)}
        >
          Cancel
        </button>
      </>
    );
  }

  function documentActions(document: DocumentSummary): ReactNode {
    if (confirmDeleteId === document.id) return null;
    return (
      <>
        {document.status === "failed" && (
          <button
            type="button"
            className="btn min-h-10 px-2 py-0.5 text-[11px]"
            disabled={retryingId === document.id}
            onClick={() => void retryDocument(document.id)}
          >
            {retryingId === document.id ? "Retrying…" : "Retry"}
          </button>
        )}
        <label
          className="btn btn-quiet min-h-10 cursor-pointer px-2 py-0.5 text-[11px]"
          title="Upload a newer version. It becomes active only after indexing succeeds."
        >
          Replace
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(event) => {
              const picked = event.target.files?.[0] ?? null;
              event.target.value = "";
              if (!picked) return;
              const invalid = validateFile(picked);
              if (invalid) {
                setActionError(invalid);
                return;
              }
              void api
                .uploadDocument(picked, document.id)
                .then((response) => {
                  setDocuments((previous) =>
                    previous
                      ? previous.map((entry) =>
                          entry.id === document.id ? response.document : entry,
                        )
                      : previous,
                  );
                  awaitingReady.current = document.id;
                })
                .catch((err: unknown) => {
                  if (isUnauthorized(err)) {
                    window.location.replace("/login");
                    return;
                  }
                  setActionError(errorMessage(err));
                });
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-quiet min-h-10 px-2 py-0.5 text-[11px] hover:!text-danger"
          aria-label={`Delete ${document.name}`}
          onClick={() => setConfirmDeleteId(document.id)}
        >
          Delete
        </button>
      </>
    );
  }

  function replaceWait(wait: Wait | null) {
    setMessages((previous) => {
      const last = previous[previous.length - 1];
      if (last?.role !== "wait") return previous;
      return wait
        ? [...previous.slice(0, -1), { ...last, wait }]
        : previous.slice(0, -1);
    });
  }

  /** Send one question and render whatever the API says it is: answer, indexing, failure. */
  async function ask(
    asked: string,
    args: {
      documentIds: string[] | null;
      conversationId: string | null;
      token: number;
      appendUser?: boolean;
    },
  ) {
    if (args.appendUser) {
      setMessages((previous) => [...previous, { role: "user", content: asked }]);
      setSuggestion(null);
    }
    setPending(true);
    setChatError("");

    let response;
    try {
      response = await api.chat({
        question: asked,
        documentIds: args.documentIds,
        conversationId: args.conversationId,
      });
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      if (args.appendUser) {
        setMessages((previous) => previous.slice(0, -1));
        setQuestion(asked);
      }
      setChatError(errorMessage(err));
      setPending(false);
      inputRef.current?.focus();
      return;
    }

    if (waitToken.current !== args.token) return;

    if (response.status !== "indexing") {
      const answered = response;
      const isNew = conversationId === null;
      setConversationId(answered.conversationId);
      replaceWait(null);
      setMessages((previous) => [...previous, { role: "assistant", answered }]);
      setPending(false);
      if (answered.citations.length > 0) setPanelOpen(true);
      // The title comes from the first question and the time from the last
      // message, so the list is only right after refetching.
      if (isNew || answered.citations.length > 0) void loadConversations();
      return;
    }

    // status: "indexing" — nothing was persisted; resend the same question later.
    const indexing: ChatIndexing = response;
    attemptStart.current = nowMs();
    const wait: Wait = indexing.failed
      ? { kind: "failed", pending: indexing.pendingDocuments }
      : { kind: "indexing", pending: indexing.pendingDocuments };

    setMessages((previous) => {
      const base =
        previous[previous.length - 1]?.role === "wait"
          ? previous.slice(0, -1)
          : previous;
      return [
        ...base,
        {
          role: "wait",
          wait,
          question: asked,
          documentIds: args.documentIds,
          conversationId: args.conversationId,
        },
      ];
    });
    setPending(false);
    void loadDocuments();

    if (indexing.failed) return;

    const delay = indexing.retryAfterMs > 0 ? indexing.retryAfterMs : POLL_MS;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollTimer.current = setTimeout(() => {
      if (waitToken.current !== args.token) return;
      if (Date.now() - attemptStart.current > SLOW_AFTER_MS) {
        replaceWait({ kind: "slow", pending: indexing.pendingDocuments });
        void loadDocuments();
        return;
      }
      void ask(asked, { ...args, appendUser: false });
    }, delay);
  }

  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || pending) return;

    if (!canAsk) {
      setChatError(
        sourceIds !== null && sourceIds.length === 0
          ? "Select at least one document to ask about."
          : "No indexed documents yet. Upload a PDF first.",
      );
      return;
    }

    const token = waitToken.current + 1;
    waitToken.current = token;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    setQuestion("");
    void ask(trimmed, {
      documentIds: sourceIds,
      conversationId,
      token,
      appendUser: true,
    });
  }

  function onComposerKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  function askAgain(
    wait: Wait,
    asked: string,
    documentIds: string[] | null,
    convo: string | null,
  ) {
    const token = waitToken.current + 1;
    waitToken.current = token;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    setMessages((previous) => previous.slice(0, -1));
    void ask(asked, { documentIds, conversationId: convo, token });
  }

  const lastAnswer = [...messages]
    .reverse()
    .find((turn): turn is Extract<Turn, { role: "assistant" }> =>
      turn.role === "assistant",
    );
  const answerCitations = lastAnswer?.answered.citations ?? [];

  const placeholder =
    sourceIds !== null && sourceIds.length === 0
      ? "Select at least one document"
      : sourceIds === null
        ? hasDocuments
          ? `Ask across ${documents?.length ?? 0} ${documents?.length === 1 ? "document" : "documents"}`
          : "Ask across your documents"
        : selected
          ? `Ask about ${selected.name}`
          : `Ask across ${sourceIds.length} selected ${sourceIds.length === 1 ? "document" : "documents"}`;

  const scopeLabel =
    sourceIds === null
      ? "All documents"
      : sourceIds.length === 0
        ? "No sources selected"
        : (selected?.name ??
          `${sourceIds.length} ${sourceIds.length === 1 ? "document" : "documents"}`);

  // The right rail's content, shared by the ≥1180px column and the 980–1180px
  // overlay: documents (scope, rows, upload) above evidence (this answer's
  // sources). The upload sits at the bottom of the documents section: the list
  // is scanned repeatedly, adding a PDF is occasional, and a dropzone at the
  // top would push the live status of what is already indexed down the rail.
  const railDocuments = (
    <>
      <div className="flex min-h-0 max-h-[58%] shrink-0 flex-col">
        <div className="flex items-baseline justify-between gap-3 px-5 pt-5 pb-2">
          <h2 className="panel-title">Documents</h2>
          <span className="type-meta" aria-live="polite">
            {documents === null ? "loading" : documents.length}
          </span>
        </div>

        <nav aria-label="Answer scope" className="min-h-0 flex-1 overflow-y-auto">
          <RailRow
            label="All documents"
            active={sourceIds === null}
            onClick={() => setSources(null)}
            meta={documents === null ? "" : `${askable.length} indexed`}
          />
          {documents?.map((document) => (
            <RailRow
              key={document.id}
              label={document.name}
              active={(sourceIds ?? []).includes(document.id)}
              onClick={() => toggleSource(document.id)}
              status={document.status}
              meta={[
                document.pageCount !== null ? `${document.pageCount}p` : null,
                document.versionCount > 0 ? `v${document.versionCount}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              actions={documentActions(document)}
              confirm={confirmBar(document)}
            />
          ))}
          {documents !== null && documents.length === 0 && (
            <p className="px-5 py-4 text-sm leading-relaxed text-ink-faint">
              No documents yet. Add a PDF below.
            </p>
          )}
        </nav>

        <div className="border-t border-rule p-4">
          <label
            onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={acceptDrop}
            className={`flex cursor-pointer flex-col gap-2 rounded-sm border px-3 py-3 transition-colors ${
              dragOver
                ? "border-accent bg-accent-tint"
                : "border-ink/35 bg-surface hover:border-ink hover:bg-sunken/40"
            }`}
          >
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              disabled={uploading}
              onChange={pickFile}
            />
            <span className="flex items-center gap-2 font-serif text-[15px]">
              {uploading ? <Spinner className="h-3.5 w-3.5" /> : <DocIcon />}
              {uploading ? "Uploading…" : "Add document"}
            </span>
            <span className="type-meta">PDF · up to {Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB</span>
          </label>
          {uploadError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {uploadError}
            </p>
          )}
          {actionError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {actionError}
            </p>
          )}
          {documentsError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {documentsError}{" "}
              <button
                type="button"
                className="underline underline-offset-4"
                onClick={() => void loadDocuments()}
              >
                Try again
              </button>
            </p>
          )}
        </div>
      </div>

      <div
        aria-label="Evidence"
        className="flex min-h-0 flex-1 flex-col border-t border-ink"
      >
        <div className="flex items-baseline justify-between gap-3 px-5 pt-4 pb-2">
          <h2 className="panel-title">Evidence</h2>
          <span className="type-meta">{answerCitations.length}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-4">
          {answerCitations.length === 0 ? (
            <p className="px-5 text-sm leading-relaxed text-ink-faint">
              Sources appear here.
            </p>
          ) : (
            <ol>
              {answerCitations.map((citation, index) => (
                <li key={`${citation.chunkId}-${index}`}>
                  <button
                    type="button"
                    onClick={() => openCitation(citation)}
                    className="flex w-full items-baseline gap-2 border-b border-rule/60 px-5 py-2 text-left hover:bg-sunken/60"
                  >
                    <span className="font-mono text-[11px] tabular-nums text-accent">
                      p.{citation.page}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-serif text-sm">
                      {citation.documentName}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col min-[980px]:h-[calc(100dvh-3.5rem)]">
      {/* mobile: the rail as a chip scroller */}
      <div className="border-b border-rule min-[980px]:hidden">
        {conversations.length > 0 && (
          <details className="border-b border-rule">
            <summary className="type-meta cursor-pointer px-4 py-2 select-none">
              Chats · {conversations.length}
            </summary>
            <div className={showAllChats ? "max-h-52 overflow-y-auto" : ""}>
              {(showAllChats ? conversations : conversations.slice(0, 5)).map((conversation) => (
                <ChatRow
                  key={conversation.id}
                  id={conversation.id}
                  title={conversation.title}
                  where={
                    conversation.documentIds === null
                      ? "All documents"
                      : conversation.documentNames.length === 1
                        ? conversation.documentNames[0]
                        : `${conversation.documentNames.length} documents`
                  }
                  when={relativeTime(conversation.updatedAt)}
                  count={conversation.messageCount}
                  active={conversationId === conversation.id}
                  disabled={loadingConversation}
                />
              ))}
              {conversations.length > 5 && (
                <div className="px-5 pb-3 pt-1">
                  <button
                    type="button"
                    className="type-meta underline-offset-4 hover:text-ink hover:underline"
                    aria-expanded={showAllChats}
                    onClick={() => setShowAllChats((open) => !open)}
                  >
                    {showAllChats ? "Show fewer" : `All chats · ${conversations.length}`}
                  </button>
                </div>
              )}
              <button
                type="button"
                className="flex w-full items-center gap-2 border-t border-rule px-5 py-2.5 text-left text-sm text-ink-soft hover:text-ink"
                onClick={newChat}
              >
                <span aria-hidden className="font-mono text-base leading-none">+</span>
                New chat
              </button>
            </div>
          </details>
        )}
        <div className="relative flex items-stretch gap-0 overflow-x-auto">
          <DocumentChip
            label="All documents"
            active={sourceIds === null}
            onClick={() => setSources(null)}
          />
          {documents?.map((document) => (
            <DocumentChip
              key={document.id}
              label={document.name}
              status={document.status}
              active={(sourceIds ?? []).includes(document.id)}
              onClick={() => toggleSource(document.id)}
            />
          ))}
          <label className="flex shrink-0 cursor-pointer items-center gap-2 border-l border-rule px-4 py-3 text-sm text-ink-soft hover:text-ink">
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              disabled={uploading}
              onChange={pickFile}
            />
            {uploading ? <Spinner className="h-3 w-3" /> : <span aria-hidden>+</span>}
            {uploading ? "Uploading…" : "Add"}
          </label>
        </div>
        {uploadError && (
          <p role="alert" className="px-4 py-2 text-sm text-danger">
            {uploadError}
          </p>
        )}
        {selected && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule px-4 py-2">
            <StatusMark status={selected.status} />
            <span className="type-meta whitespace-nowrap tabular-nums">
              {selected.pageCount ?? "–"}p · v{selected.versionCount}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-1">
              {documentActions(selected)}
            </div>
          </div>
        )}
        {selected && confirmDeleteId === selected.id && (
          <div className="flex items-center justify-between gap-2 border-t border-rule bg-accent-tint/60 px-4 py-2">
            <span className="text-[11px] text-ink-soft">Delete this document?</span>
            <span className="flex shrink-0 items-center gap-1">
              {confirmBar(selected)}
            </span>
          </div>
        )}
      </div>

      {/* Desktop: three columns. Chats (left), the conversation (middle,
          fills its track), documents over evidence (right). 980–1180px drops
          the right column into an overlay panel. */}
      <div className="flex min-h-0 flex-1 min-[980px]:grid min-[980px]:grid-cols-[15rem_minmax(0,1fr)] min-[1180px]:grid-cols-[15rem_minmax(0,1fr)_21rem]">
        {/* Left rail: chats only */}
        <aside
          aria-label="Chats"
          className="hidden min-h-0 flex-col border-r border-rule min-[980px]:flex"
        >
          <div className="flex items-baseline justify-between gap-3 px-5 pt-5 pb-3">
            <h2 className="panel-title">Chats</h2>
          </div>

          <nav
            aria-label="Chat history"
            className="min-h-0 flex-1 overflow-y-auto"
          >
            {conversations.length === 0 ? (
              <p className="px-5 pb-4 text-sm leading-relaxed text-ink-faint">
                No chats yet.
              </p>
            ) : (
              (showAllChats ? conversations : conversations.slice(0, 5)).map((conversation) => (
                <ChatRow
                  key={conversation.id}
                  id={conversation.id}
                  title={conversation.title}
                  where={
                    conversation.documentIds === null
                      ? "All documents"
                      : conversation.documentNames.length === 1
                        ? conversation.documentNames[0]
                        : `${conversation.documentNames.length} documents`
                  }
                  when={relativeTime(conversation.updatedAt)}
                  count={conversation.messageCount}
                  active={conversationId === conversation.id}
                  disabled={loadingConversation}
                />
              ))
            )}
            {conversations.length > 5 && (
              <div className="px-5 pb-3 pt-1">
                <button
                  type="button"
                  className="type-meta underline-offset-4 hover:text-ink hover:underline"
                  aria-expanded={showAllChats}
                  onClick={() => setShowAllChats((open) => !open)}
                >
                  {showAllChats ? "Show fewer" : `All chats · ${conversations.length}`}
                </button>
              </div>
            )}
          </nav>

          <div className="border-t border-rule p-3">
            <button
              type="button"
              className="btn btn-quiet min-h-10 w-full justify-start gap-2 text-sm"
              onClick={newChat}
            >
              <span aria-hidden className="font-mono text-base leading-none">+</span>
              New chat
            </button>
          </div>
        </aside>

        {/* Middle: the conversation, edge to edge inside its column */}
        <section
          aria-label="Chat"
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={acceptDrop}
          className={`relative flex min-h-0 min-w-0 flex-col ${
            dragOver ? "outline outline-2 -outline-offset-4 outline-accent" : ""
          }`}
        >
          <div className="border-b border-rule">
            <div className={`${PANE} flex min-h-14 items-center justify-between gap-4`}>
            <div className="flex min-w-0 items-baseline gap-3">
              <h1 className="truncate font-serif text-[1.15rem] leading-tight">
                {scopeLabel}
              </h1>
              {selected && <StatusMark status={selected.status} />}
              {sourceIds === null && documents !== null && hasDocuments && (
                <span className="type-meta hidden sm:inline">
                  {documents.length} {documents.length === 1 ? "document" : "documents"}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {/* Overlay trigger, 980–1180px only: the rail is not a column there */}
              <button
                ref={panelButtonRef}
                type="button"
                className="btn btn-quiet min-h-10 text-xs min-[980px]:inline-flex min-[1180px]:hidden"
                aria-expanded={panelOpen}
                aria-controls="documents-panel"
                onClick={() => setPanelOpen((open) => !open)}
              >
                Documents
                <span aria-hidden className="font-mono text-[10px]">
                  {answerCitations.length > 0 ? `· ${answerCitations.length}` : "+"}
                </span>
              </button>
            </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
              <div className={`${PANE} py-8 sm:py-10`}>
                  {documents === null ? (
                    <p className="type-meta flex items-center gap-2">
                      <Spinner className="h-3 w-3" />
                      loading documents
                    </p>
                  ) : !hasDocuments && messages.length === 0 && !pending ? (
                    <EmptyState
                      uploading={uploading}
                      error={uploadError}
                      onPick={pickFile}
                      dragOver={dragOver}
                      onDragOver={onDragOver}
                      onDragLeave={onDragLeave}
                      onDrop={acceptDrop}
                    />
                  ) : selected && selected.status === "processing" && messages.length === 0 ? (
                    <IndexingState
                      document={selected}
                      onPick={pickFile}
                      uploading={uploading}
                    />
                  ) : selected && selected.status === "failed" && messages.length === 0 ? (
                    <FailedState
                      document={selected}
                      retrying={retryingId === selected.id}
                      onRetry={() => void retryDocument(selected.id)}
                      onPick={pickFile}
                      uploading={uploading}
                      error={actionError}
                    />
                  ) : messages.length === 0 && !pending ? (
                    <div className="py-10">
                      <p className="font-serif text-2xl leading-snug">
                        {sourceIds === null
                          ? "Ask across your documents."
                          : sourceIds.length === 0
                            ? "Choose the documents to ask."
                            : selected
                              ? `Ask about ${selected.name}.`
                              : `Ask across ${sourceIds.length} documents.`}
                      </p>
                      <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-soft">
                        Start with something specific: a section, a figure, a
                        date. If the answer is not in the documents you have
                        selected, you will be told so instead of being given a
                        guess.
                      </p>
                    </div>
                  ) : null}

                  <div
                    aria-live="polite"
                    aria-relevant="additions"
                    className="space-y-8"
                  >
                    {messages.map((turn, index) => {
                      if (turn.role === "user") {
                        return (
                          <div key={`${index}-user`}>
                            <p className="type-meta">You</p>
                            <p className="mt-1 font-serif text-[1.2rem] leading-snug whitespace-pre-wrap text-ink">
                              {turn.content}
                            </p>
                          </div>
                        );
                      }

                      if (turn.role === "wait") {
                        const names = turn.wait.pending.map((d) => d.name).join(", ");
                        if (turn.wait.kind === "failed") {
                          return (
                            <div
                              key={`${index}-wait`}
                              className="rounded-sm border border-danger/40 bg-accent-tint px-4 py-3"
                            >
                              <p className="font-serif text-lg text-danger">
                                Indexing failed
                              </p>
                              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                                {names || "The document"} could not be indexed,
                                so the question was not answered. Retry
                                indexing, then ask again.
                              </p>
                              <div className="mt-3 flex flex-wrap gap-2">
                                {turn.wait.pending[0] && (
                                  <button
                                    type="button"
                                    className="btn px-3 py-1 text-xs"
                                    onClick={() =>
                                      void retryDocument(turn.wait.pending[0].id)
                                    }
                                  >
                                    Retry indexing
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-quiet px-3 py-1 text-xs"
                                  onClick={() =>
                                    askAgain(
                                      turn.wait,
                                      turn.question,
                                      turn.documentIds,
                                      turn.conversationId,
                                    )
                                  }
                                >
                                  Ask again
                                </button>
                              </div>
                            </div>
                          );
                        }
                        return (
                          <div key={`${index}-wait`}>
                            <div className="flex items-center gap-3">
                              <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-warn" />
                              <p className="font-serif text-lg">
                                {turn.wait.kind === "slow"
                                  ? "This update is taking longer than usual."
                                  : "New version received. Indexing now."}
                              </p>
                            </div>
                            <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                              {turn.wait.kind === "slow" ? (
                                <>
                                  {names} is still processing after two
                                  minutes. You can wait, or ask again once it
                                  shows ready in the document list.
                                </>
                              ) : (
                                <>
                                  I&rsquo;ll answer as soon as{" "}
                                  {names || "the document"} is ready. Nothing
                                  was saved; the same question is re-sent
                                  automatically.
                                </>
                              )}
                            </p>
                            <div className="mt-3 flex flex-wrap items-center gap-3">
                              {turn.wait.kind !== "slow" && (
                                <span className="type-meta flex items-center gap-2">
                                  <Spinner className="h-3 w-3" />
                                  checking every 2s
                                </span>
                              )}
                              <button
                                type="button"
                                className="btn btn-quiet px-2 py-1 text-xs"
                                onClick={() =>
                                  askAgain(
                                    turn.wait,
                                    turn.question,
                                    turn.documentIds,
                                    turn.conversationId,
                                  )
                                }
                              >
                                Ask again
                              </button>
                            </div>
                          </div>
                        );
                      }

                      const { answered } = turn;
                      const isRefusal =
                        answered.kind === "refusal" ||
                        (answered.kind === undefined && answered.refused);
                      return (
                        <article key={`${index}-assistant`} className="answer-in">
                          <p className="type-meta">Answer</p>
                          <div className="mt-1">
                            {isRefusal ? (
                              <div className="rounded-sm border border-rule-strong bg-surface px-4 py-3">
                                <p className="font-serif text-lg">
                                  Not found in your documents
                                </p>
                                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                                  {answered.answer &&
                                  /didn.t catch a question/i.test(answered.answer)
                                    ? answered.answer
                                    : "Nothing indexed matches this question. Try different wording, or add the document that covers it."}
                                </p>
                              </div>
                            ) : (
                              <p className="font-serif text-[1.14rem] leading-[1.72] whitespace-pre-wrap text-ink">
                                {answered.answer}
                              </p>
                            )}

                            {answered.excludedDocuments &&
                              answered.excludedDocuments.length > 0 && (
                                <p className="type-meta mt-3 !text-ink-soft">
                                  Not used:{" "}
                                  {answered.excludedDocuments
                                    .map((d) => d.name)
                                    .join(", ")}{" "}
                                  {answered.excludedDocuments.length === 1
                                    ? "is"
                                    : "are"}{" "}
                                  updating.
                                </p>
                              )}

                            {answered.citations.length > 0 && (
                              <div className="mt-5">
                                <p className="type-meta mb-1">
                                  Sources · {answered.citations.length}
                                </p>
                                <div role="group" aria-label="Sources for this answer">
                                  {answered.citations.map((citation, citationIndex) => (
                                    <CitationMark
                                      key={`${citation.chunkId}-${citationIndex}`}
                                      citation={citation}
                                      index={citationIndex}
                                      onOpen={() => openCitation(citation)}
                                    />
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}

                    {pending && (
                      <div
                        className="flex items-center gap-3 text-sm text-ink-soft"
                        role="status"
                      >
                        <Spinner />
                        Searching your documents…
                      </div>
                    )}
                  </div>

                  {suggestion && messages.length === 0 && (
                    <div className="mt-8 flex flex-wrap items-baseline gap-x-3 gap-y-2 border-t border-rule pt-4">
                      <span className="type-meta">Try</span>
                      <button
                        type="button"
                        onClick={() => {
                          setQuestion(suggestion);
                          setSuggestion(null);
                          inputRef.current?.focus();
                        }}
                        className="text-left font-serif text-[15px] text-ink-soft underline decoration-rule-strong underline-offset-4 hover:text-ink hover:decoration-accent"
                      >
                        {suggestion}
                      </button>
                    </div>
                  )}

                  <div ref={endRef} />
                </div>
              </div>

              {chatError && (
                <p
                  role="alert"
                  className={`${PANE} pb-2 text-sm text-danger`}
                >
                  {chatError}
                </p>
              )}

              <form
                onSubmit={submit}
                className="border-t border-ink bg-paper/95 pb-3 pt-3 backdrop-blur-sm"
              >
                <div className={PANE}>
                  <label htmlFor="question" className="sr-only">
                    Your question
                  </label>
                  <div className="flex items-end gap-2 rounded-sm border border-rule-strong bg-surface focus-within:border-ink">
                    <textarea
                      id="question"
                      ref={inputRef}
                      rows={1}
                      value={question}
                      maxLength={2000}
                      onChange={(event) => setQuestion(event.target.value)}
                      onKeyDown={onComposerKeyDown}
                      disabled={pending}
                      placeholder={placeholder}
                      aria-describedby="composer-hint"
                      className="min-h-12 w-full resize-none bg-transparent px-3 py-3 font-serif text-[1.05rem] leading-snug text-ink outline-none placeholder:text-ink-faint disabled:opacity-60"
                    />
                    <button
                      type="submit"
                      className="btn btn-primary m-1.5 min-h-10 shrink-0"
                      disabled={pending || !question.trim() || !canAsk}
                    >
                      {pending && <Spinner />}
                      {pending ? "Asking…" : "Ask"}
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-2">
                    <p id="composer-hint" className="type-meta">
                      Enter sends · Shift + Enter adds a line
                    </p>
                    {!canAsk && documents !== null && !documentsError && (
                      <p className="text-xs text-ink-soft">
                        {hasDocuments
                          ? "This document is not indexed yet."
                          : "Add a PDF to start."}
                      </p>
                    )}
                  </div>
                </div>
              </form>
          </div>
        </section>

        {/* Right rail (≥1180px): documents above, evidence below, each
            scrolling on its own. */}
        <aside
          id="right-rail"
          aria-label="Documents and evidence"
          className="hidden min-h-0 flex-col border-l border-rule min-[1180px]:flex"
        >
          {railDocuments}
        </aside>
      </div>

      {/* 980–1180px: the same rail as an overlay panel */}
      {panelOpen && (
        <div className="fixed inset-0 z-40 min-[980px]:block min-[1180px]:hidden">
          <button
            type="button"
            aria-label="Close documents panel"
            tabIndex={-1}
            onClick={closePanel}
            className="absolute inset-0 h-full w-full cursor-default bg-ink/25"
          />
          <aside
            id="documents-panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="documents-panel-heading"
            className="absolute inset-y-0 right-0 flex w-full max-w-[22rem] flex-col border-l border-ink bg-surface"
          >
            <div className="flex items-center justify-between border-b border-rule px-5 py-3">
              <h2 id="documents-panel-heading" className="panel-title">
                Documents and sources
              </h2>
              <button
                type="button"
                className="btn btn-quiet min-h-10 min-w-10 px-2 py-1"
                onClick={closePanel}
                aria-label="Close documents panel"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path
                    d="m6 6 12 12M18 6 6 18"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
                <span className="text-xs">Esc</span>
              </button>
            </div>
            {railDocuments}
          </aside>
        </div>
      )}

      {selectedCitation && (
        <CitationDrawer citation={selectedCitation} onClose={closeCitation} />
      )}
    </div>
  );
}

function RailRow({
  label,
  meta,
  active,
  status,
  actions,
  confirm,
  onClick,
}: {
  label: string;
  meta?: string;
  active: boolean;
  status?: Status;
  actions?: ReactNode;
  /** A destructive confirmation, rendered as its own full-width bar. */
  confirm?: ReactNode;
  onClick: () => void;
}) {
  return (
    <div
      className={`group border-b border-rule ${
        active ? "bg-sunken/70" : "hover:bg-sunken/40"
      }`}
    >
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={onClick}
          aria-current={active ? "true" : undefined}
          className="flex min-w-0 flex-1 items-baseline gap-2.5 px-5 py-3 text-left"
        >
          <span
            aria-hidden
            className={`mt-[0.4rem] h-2 w-2 shrink-0 rounded-full ${
              active
                ? "bg-accent"
                : !status
                  ? "bg-rule-strong"
                  : status === "processing"
                    ? "animate-pulse bg-warn"
                    : status === "failed" || status === "none"
                      ? "bg-danger"
                      : "bg-good"
            }`}
          />
          <span className="min-w-0 flex-1">
            <span
              className={`block truncate font-serif text-[15px] leading-snug ${
                active ? "text-ink" : "text-ink-soft"
              }`}
              title={label}
            >
              {label}
            </span>
            {(meta || status) && (
              <span className="mt-0.5 flex items-center gap-2 overflow-hidden">
                {status && <StatusMark status={status} />}
                {meta && (
                  <span className="type-meta whitespace-nowrap tabular-nums">
                    {meta}
                  </span>
                )}
              </span>
            )}
          </span>
        </button>
        {actions && !confirm && (
          <div
            className={`flex shrink-0 items-center gap-0.5 pr-2 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 ${
              status === "failed" ? "opacity-100" : "opacity-0"
            }`}
          >
            {actions}
          </div>
        )}
      </div>
      {confirm && (
        <div className="flex items-center justify-between gap-2 border-t border-rule bg-accent-tint/60 px-5 py-2">
          <span className="text-[11px] text-ink-soft">Delete this document?</span>
          <span className="flex shrink-0 items-center gap-1">{confirm}</span>
        </div>
      )}
    </div>
  );
}

/** One saved conversation in the rail. Two lines, both truncated, never wrapping. */
function ChatRow({
  id,
  title,
  where,
  when,
  count,
  active,
  disabled,
}: {
  id: string;
  title: string;
  where: string;
  when: string;
  count: number;
  active: boolean;
  disabled: boolean;
}) {
  // A real <a href>: right-click offers "Open link in new tab", middle-click and
  // ⌘/Ctrl-click work, and the URL is copyable.
  return (
    <Link
      href={`/c/${id}`}
      aria-current={active ? "page" : undefined}
      title={`${title} · ${where}`}
      className={`flex w-full flex-col gap-0.5 border-b border-rule/60 px-5 py-2.5 text-left ${
        active ? "bg-sunken/70" : "hover:bg-sunken/40"
      } ${disabled ? "pointer-events-none opacity-60" : ""}`}
    >
      <span
        className={`truncate font-serif text-[13.5px] leading-snug ${
          active ? "text-ink" : "text-ink-soft"
        }`}
      >
        {title}
      </span>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="type-meta min-w-0 flex-1 truncate">{where}</span>
        <span className="type-meta shrink-0 whitespace-nowrap">
          {count} · {when}
        </span>
      </span>
    </Link>
  );
}

function DocumentChip({
  label,
  active,
  status,
  onClick,
}: {
  label: string;
  active: boolean;
  status?: Status;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={`flex shrink-0 items-center gap-2 border-r border-rule px-4 py-3 text-sm ${
        active ? "bg-ink text-paper" : "text-ink-soft"
      }`}
    >
      {status && (
        <span
          aria-hidden
          className={`h-1.5 w-1.5 rounded-full ${
            status === "ready"
              ? "bg-good"
              : status === "processing"
                ? "animate-pulse bg-warn"
                : "bg-danger"
          }`}
        />
      )}
      <span className="max-w-[12rem] truncate font-serif">{label}</span>
      {status === "processing" && <span className="type-meta !text-inherit">…</span>}
    </button>
  );
}

function EmptyState({
  uploading,
  error,
  onPick,
  dragOver,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  uploading: boolean;
  error: string;
  onPick: (event: ChangeEvent<HTMLInputElement>) => void;
  dragOver: boolean;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}) {
  return (
    <div className="py-4 sm:py-8">
      <h2 className="type-display max-w-[16ch]">
        Ask your documents.
      </h2>
      <p className="mt-4 max-w-[46ch] font-serif text-lg leading-relaxed text-ink-soft">
        Upload a PDF. Ask in plain language. Every answer points to the page it
        came from.
      </p>

      <label
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`mt-10 flex min-h-44 cursor-pointer flex-col justify-between gap-8 rounded-sm border border-dashed px-5 py-5 transition-colors sm:min-h-52 sm:px-7 sm:py-6 ${
          dragOver
            ? "border-accent bg-accent-tint"
            : "border-ink/30 bg-surface hover:border-ink hover:bg-sunken/40"
        }`}
      >
        <input
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          disabled={uploading}
          onChange={onPick}
        />
        <DocIcon className="h-6 w-6 text-ink-soft" />
        <span>
          <span className="block font-serif text-2xl leading-snug">
            {uploading ? "Uploading…" : "Drop a PDF here"}
          </span>
          <span className="type-meta mt-2 block">
            or click to choose · PDF up to {Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB · private to you
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="mt-10 border-t border-ink pt-4">
        <p className="type-meta">Once indexed, you can ask things like</p>
        <ul className="mt-3 space-y-2 font-serif text-[1.02rem] text-ink-soft">
          <li>“What is the monthly price for Enterprise Plus?”</li>
          <li>“When does the contract renew, and what notice is required?”</li>
          <li>“Which obligations survive termination?”</li>
        </ul>
      </div>
    </div>
  );
}

function IndexingState({
  document,
  onPick,
  uploading,
}: {
  document: DocumentSummary;
  onPick: (event: ChangeEvent<HTMLInputElement>) => void;
  uploading: boolean;
}) {
  return (
    <div className="py-4 sm:py-8">
      <div className="flex items-center gap-3">
        <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-warn" />
        <h2 className="font-serif text-2xl leading-snug">
          Indexing <span className="italic">{document.name}</span>…
        </h2>
      </div>
      <p className="mt-3 max-w-[52ch] text-sm leading-relaxed text-ink-soft">
        Reading every page, then making it searchable. This usually takes a
        few seconds for a short PDF and longer for a long one. The composer
        unlocks when it is ready.
      </p>
      <dl className="mt-8 max-w-sm border-t border-ink text-sm">
        <div className="flex justify-between border-b border-rule py-2">
          <dt className="type-meta">pages</dt>
          <dd className="font-mono text-xs tabular-nums">
            {document.pageCount ?? "—"}
          </dd>
        </div>
        <div className="flex justify-between border-b border-rule py-2">
          <dt className="type-meta">versions</dt>
          <dd className="font-mono text-xs tabular-nums">{document.versionCount}</dd>
        </div>
        <div className="flex justify-between border-b border-rule py-2">
          <dt className="type-meta">status</dt>
          <dd>
            <StatusMark status={document.status} />
          </dd>
        </div>
      </dl>
      <label className="btn btn-quiet mt-6 cursor-pointer text-xs">
        <input
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          disabled={uploading}
          onChange={onPick}
        />
        Choose another file instead
      </label>
    </div>
  );
}

function FailedState({
  document,
  retrying,
  onRetry,
  onPick,
  uploading,
  error,
}: {
  document: DocumentSummary;
  retrying: boolean;
  onRetry: () => void;
  onPick: (event: ChangeEvent<HTMLInputElement>) => void;
  uploading: boolean;
  error: string;
}) {
  return (
    <div className="py-4 sm:py-8">
      <h2 className="font-serif text-2xl leading-snug text-danger">
        Indexing failed for{" "}
        <span className="italic">{document.name}</span>
      </h2>
      <p className="mt-3 max-w-[52ch] text-sm leading-relaxed text-ink-soft">
        {document.error ||
          "The file could not be read. It may be scanned images rather than text, damaged, or in a format the extractor cannot open."}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying && <Spinner />}
          {retrying ? "Retrying…" : "Retry"}
        </button>
        <label className="btn cursor-pointer">
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            disabled={uploading}
            onChange={onPick}
          />
          Choose another file
        </label>
      </div>
    </div>
  );
}
