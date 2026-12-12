"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { api, errorMessage, isUnauthorized } from "@/lib/api";
import type {
  ChatAnswered,
  ChatIndexing,
  Citation,
  DocumentSummary,
  PendingDocument,
} from "@/lib/types";
import { DocIcon, Spinner } from "./spinner";

type Scope = "all" | "document";

/** Where the question stands while it waits on a reindex. */
type Wait =
  | { kind: "indexing"; pending: PendingDocument[] }
  | { kind: "failed"; pending: PendingDocument[] }
  | { kind: "slow"; pending: PendingDocument[] };

type Turn =
  | { role: "user"; content: string }
  | { role: "assistant"; answered: ChatAnswered }
  | { role: "wait"; wait: Wait; question: string; documentId: string | null; conversationId: string | null };

const POLL_FALLBACK_MS = 2000;
const SLOW_AFTER_MS = 120_000;

// Kept out of the component so the render purity rule sees no clock read.
function nowMs(): number {
  return Date.now();
}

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
        className="absolute inset-y-0 right-0 flex w-full max-w-[29rem] flex-col border-l border-ink bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-rule px-5 py-3">
          <h2 id="citation-heading" className="type-meta !text-ink">
            Source
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-quiet px-2 py-1"
            onClick={onClose}
            aria-label="Close source panel"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              className="h-4 w-4"
            >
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
      <span className="w-6 shrink-0 font-mono text-[11px] tabular-nums text-accent">
        {index + 1}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-serif text-sm leading-snug text-ink">
          {citation.documentName}
        </span>
        <span className="type-meta mt-0.5 block truncate">
          {citation.quote}
        </span>
      </span>
      <span className="type-meta shrink-0 !text-ink-soft">
        p.{citation.page}
      </span>
    </button>
  );
}

export function ChatView() {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [documentsError, setDocumentsError] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [documentId, setDocumentId] = useState("");

  const [messages, setMessages] = useState<Turn[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [chatError, setChatError] = useState("");
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(
    null,
  );

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptStart = useRef(0);
  // Guards against a scope change mid-wait resuming a stale question.
  const waitToken = useRef(0);

  // A document being reindexed stays selectable: asking about it is what
  // surfaces the "indexing" state, and the question is re-sent once ready.
  const selectableDocuments =
    documents?.filter(
      (document) =>
        document.status === "ready" || document.status === "processing",
    ) ?? [];
  const hasDocuments = (documents?.length ?? 0) > 0;
  const canAsk = scope === "all" ? hasDocuments : Boolean(documentId);

  const applyDocuments = useCallback((next: DocumentSummary[]) => {
    setDocuments(next);
    setDocumentsError("");
    setDocumentId((current) => {
      const stillUsable = next.some(
        (document) =>
          document.id === current &&
          (document.status === "ready" || document.status === "processing"),
      );
      return stillUsable
        ? current
        : (next.find((document) => document.status === "ready")?.id ??
            next.find((document) => document.status === "processing")?.id ??
            "");
    });
  }, []);

  const loadDocuments = useCallback(async () => {
    try {
      const response = await api.listDocuments();
      applyDocuments(response.documents);
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setDocumentsError(errorMessage(err));
    }
  }, [applyDocuments]);

  useEffect(() => {
    let active = true;
    api
      .listDocuments()
      .then((response) => {
        if (active) applyDocuments(response.documents);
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
  }, [applyDocuments]);

  const anyProcessing =
    documents?.some((document) => document.status === "processing") ?? false;

  useEffect(() => {
    if (!anyProcessing) return;
    const timer = setInterval(() => {
      void loadDocuments();
    }, 2000);
    return () => clearInterval(timer);
  }, [anyProcessing, loadDocuments]);

  useEffect(() => {
    if (messages.length === 0 && !pending) return;
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length, pending]);

  useEffect(
    () => () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    },
    [],
  );

  const closeCitation = useCallback(() => setSelectedCitation(null), []);

  const resetConversation = useCallback(() => {
    waitToken.current += 1;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    setMessages([]);
    setConversationId(null);
    setChatError("");
    setPending(false);
  }, []);

  function replaceWait(wait: Wait | null) {
    setMessages((previous) => {
      const last = previous[previous.length - 1];
      if (last?.role !== "wait") return previous;
      return wait ? [...previous.slice(0, -1), { ...last, wait }] : previous.slice(0, -1);
    });
  }

  /** Send one question and render whatever the API says it is: answer, indexing, failure. */
  async function ask(
    asked: string,
    args: {
      documentId: string | null;
      conversationId: string | null;
      token: number;
      appendUser?: boolean;
    },
  ) {
    if (args.appendUser) {
      setMessages((previous) => [
        ...previous,
        { role: "user", content: asked },
      ]);
    }
    setPending(true);
    setChatError("");

    let response;
    try {
      response = await api.chat({
        question: asked,
        documentId: args.documentId,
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
      setConversationId(answered.conversationId);
      replaceWait(null);
      setMessages((previous) => [...previous, { role: "assistant", answered }]);
      setPending(false);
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
          documentId: args.documentId,
          conversationId: args.conversationId,
        },
      ];
    });
    setPending(false);
    void loadDocuments();

    if (indexing.failed) return;

    const delay = indexing.retryAfterMs > 0 ? indexing.retryAfterMs : POLL_FALLBACK_MS;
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

    if (scope === "document" && !documentId) {
      setChatError("Choose a ready document first.");
      return;
    }

    const token = waitToken.current + 1;
    waitToken.current = token;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    setQuestion("");
    void ask(trimmed, {
      documentId: scope === "document" ? documentId : null,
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

  function newConversation() {
    resetConversation();
    setQuestion("");
    inputRef.current?.focus();
  }

  function askAgain(wait: Wait, asked: string, docId: string | null, convo: string | null) {
    const token = waitToken.current + 1;
    waitToken.current = token;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    setMessages((previous) => previous.slice(0, -1));
    void ask(asked, { documentId: docId, conversationId: convo, token });
  }

  async function retryDocument(documentIdToRetry: string) {
    setChatError("");
    try {
      await api.retryDocument(documentIdToRetry);
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setChatError(errorMessage(err));
      return;
    }
    void loadDocuments();
    // Indexing restarted: poll again with the same question.
    const last = messages[messages.length - 1];
    if (last?.role === "wait") {
      askAgain(
        { kind: "indexing", pending: last.wait.pending },
        last.question,
        last.documentId,
        last.conversationId,
      );
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-10 pt-10 sm:px-8 sm:pt-14">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-4">
        <h1 className="type-display">Chat</h1>
        <div className="flex items-center gap-2 pb-1">
          {messages.length > 0 && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={newConversation}
            >
              New conversation
            </button>
          )}
        </div>
      </header>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div
          role="group"
          aria-label="Answer scope"
          className="inline-flex border border-rule-strong bg-surface"
        >
          <button
            type="button"
            aria-pressed={scope === "all"}
            onClick={() => {
              if (scope !== "all") resetConversation();
              setScope("all");
              setChatError("");
            }}
            className={`px-3 py-1.5 text-[13px] transition-colors ${
              scope === "all"
                ? "bg-ink text-paper"
                : "text-ink-soft hover:text-ink"
            }`}
          >
            All documents
          </button>
          <button
            type="button"
            aria-pressed={scope === "document"}
            disabled={selectableDocuments.length === 0}
            onClick={() => {
              if (scope !== "document") resetConversation();
              setScope("document");
              setChatError("");
            }}
            className={`border-l border-rule-strong px-3 py-1.5 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              scope === "document"
                ? "bg-ink text-paper"
                : "text-ink-soft hover:text-ink"
            }`}
          >
            This document
          </button>
        </div>

        {scope === "document" && (
          <div className="flex flex-wrap items-center gap-2">
            {selectableDocuments.length > 0 ? (
              <label className="flex min-w-0 items-center gap-2 text-xs text-ink-soft">
                <span className="type-meta shrink-0">document</span>
                <select
                  value={documentId}
                  onChange={(event) => {
                    resetConversation();
                    setDocumentId(event.target.value);
                  }}
                  className="field max-w-[17rem] truncate py-1 text-[13px]"
                >
                  {selectableDocuments.map((document) => (
                    <option key={document.id} value={document.id}>
                      {document.name}
                      {document.status === "processing" ? " · indexing" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="text-xs text-ink-soft">
                No indexed documents yet.{" "}
                <Link
                  href="/"
                  className="underline decoration-rule-strong underline-offset-4 hover:decoration-accent"
                >
                  Add one in the library
                </Link>
                .
              </span>
            )}
            <button
              type="button"
              className="btn btn-quiet px-2 py-1 text-xs"
              onClick={() => void loadDocuments()}
            >
              Refresh
            </button>
          </div>
        )}

        {documents === null && !documentsError && (
          <span className="type-meta flex items-center gap-2">
            <Spinner className="h-3 w-3" />
            loading documents
          </span>
        )}
      </div>

      {documentsError && (
        <div className="mt-4 border border-danger/40 bg-accent-tint px-3 py-2 text-sm text-danger">
          <p role="alert">{documentsError}</p>
          <button
            type="button"
            className="mt-1 text-xs underline underline-offset-4"
            onClick={() => void loadDocuments()}
          >
            Try again
          </button>
        </div>
      )}

      <div
        aria-live="polite"
        aria-relevant="additions"
        className="mt-6 grid gap-8 pb-6 min-[980px]:grid-cols-[minmax(0,1fr)_15rem] min-[980px]:items-start min-[980px]:gap-12"
      >
        <div className="min-w-0 space-y-8">
          {messages.length === 0 && !pending && (
            <div className="border-y border-rule py-12">
              <p className="font-serif text-2xl">Ask a question to begin.</p>
              <p className="mt-2 max-w-[46ch] text-sm leading-relaxed text-ink-soft prose-quiet">
                Start with something specific: a section, a figure, a date. If
                the answer is not in your documents, you will be told so
                instead of being given a guess.
              </p>
            </div>
          )}

          {messages.map((turn, index) => {
            if (turn.role === "user") {
              return (
                <div key={`${index}-user`} className="flex gap-4">
                  <span className="type-meta w-6 shrink-0 pt-1 text-right">
                    Q
                  </span>
                  <p className="min-w-0 max-w-[60ch] font-serif text-[1.2rem] leading-snug whitespace-pre-wrap text-ink">
                    <span className="sr-only">You asked: </span>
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
                    className="ml-10 max-w-[60ch] border border-danger/40 bg-accent-tint px-4 py-3"
                  >
                    <p className="flex items-center gap-2 font-serif text-lg text-danger">
                      Indexing failed
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-ink-soft prose-quiet">
                      {names || "The document"} could not be indexed, so the
                      question was not answered. Retry indexing, then ask
                      again.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {turn.wait.pending[0] && (
                        <button
                          type="button"
                          className="btn px-3 py-1 text-xs"
                          onClick={() => void retryDocument(turn.wait.pending[0].id)}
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
                            turn.documentId,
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
                <div key={`${index}-wait`} className="ml-10 max-w-[60ch]">
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 animate-pulse bg-warn"
                    />
                    <p className="font-serif text-lg">
                      {turn.wait.kind === "slow"
                        ? "This update is taking longer than usual."
                        : "New version received. Indexing now."}
                    </p>
                  </div>
                  <p className="mt-1.5 pl-5 text-sm leading-relaxed text-ink-soft prose-quiet">
                    {turn.wait.kind === "slow" ? (
                      <>
                        {names} is still processing after two minutes. You can
                        wait, or ask again once it shows ready in the library.
                      </>
                    ) : (
                      <>
                        I&rsquo;ll answer as soon as {names || "the document"}{" "}
                        is ready. Nothing was saved; the same question is
                        re-sent automatically.
                      </>
                    )}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3 pl-5">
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
                          turn.documentId,
                          turn.conversationId,
                        )
                      }
                    >
                      Ask again
                    </button>
                    <Link
                      href="/"
                      className="text-xs text-ink-soft underline decoration-rule-strong underline-offset-4 hover:decoration-accent"
                    >
                      Library
                    </Link>
                  </div>
                </div>
              );
            }

            const { answered } = turn;
            const noCitations = answered.citations.length === 0;
            return (
              <article
                key={`${index}-assistant`}
                className="answer-in flex gap-4"
              >
                <span className="type-meta w-6 shrink-0 pt-1.5 text-right">
                  A
                </span>
                <div className="min-w-0 max-w-[64ch] flex-1">
                  <span className="sr-only">Answer: </span>
                  {answered.refused || noCitations ? (
                    <div className="border border-rule-strong bg-surface px-4 py-3">
                      <p className="font-serif text-lg">
                        Not found in your documents
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-ink-soft prose-quiet">
                        Nothing indexed matches this question. Try different
                        wording, or add the document that covers it.
                      </p>
                    </div>
                  ) : (
                    <p className="font-serif text-[1.08rem] leading-[1.7] whitespace-pre-wrap text-ink prose-quiet">
                      {answered.answer}
                    </p>
                  )}

                  {answered.excludedDocuments &&
                    answered.excludedDocuments.length > 0 && (
                      <p className="type-meta mt-3 !text-ink-soft">
                        Not used:{" "}
                        {answered.excludedDocuments.map((d) => d.name).join(", ")}{" "}
                        {answered.excludedDocuments.length === 1
                          ? "is"
                          : "are"}{" "}
                        updating.
                      </p>
                    )}

                  {answered.citations.length > 0 && (
                    <div className="mt-4">
                      <p className="type-meta mb-1">
                        Sources · {answered.citations.length}
                      </p>
                      <div role="group" aria-label="Sources for this answer">
                        {answered.citations.map((citation, citationIndex) => (
                          <CitationMark
                            key={`${citation.chunkId}-${citationIndex}`}
                            citation={citation}
                            index={citationIndex}
                            onOpen={() => setSelectedCitation(citation)}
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
              className="ml-10 flex items-center gap-3 text-sm text-ink-soft"
              role="status"
            >
              <Spinner />
              Searching your documents…
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* the source rail: evidence at a glance on wide screens */}
        <aside
          aria-label="Evidence"
          className="hidden min-[980px]:sticky min-[980px]:top-20 min-[980px]:block"
        >
          <div className="border-t border-ink pt-2">
            <p className="type-meta">Evidence</p>
            <EvidenceRail messages={messages} onOpen={setSelectedCitation} />
          </div>
        </aside>
      </div>

      {chatError && (
        <p
          role="alert"
          className="mt-4 border border-danger/40 bg-accent-tint px-3 py-2 text-sm text-danger"
        >
          {chatError}
        </p>
      )}

      <form
        onSubmit={submit}
        className="sticky bottom-0 mt-4 border-t border-ink bg-paper/95 pt-3 pb-3 backdrop-blur-sm"
      >
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <div className="flex items-end gap-2 border border-rule-strong bg-surface focus-within:border-ink">
          <textarea
            id="question"
            ref={inputRef}
            rows={1}
            value={question}
            maxLength={2000}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={onComposerKeyDown}
            disabled={pending}
            placeholder={
              scope === "all"
                ? "Ask across every indexed document"
                : "Ask about the selected document"
            }
            aria-describedby="composer-hint"
            className="min-h-12 w-full resize-none bg-transparent px-3 py-3 font-serif text-[1.05rem] leading-snug text-ink outline-none placeholder:text-ink-faint disabled:opacity-60"
          />
          <button
            type="submit"
            className="btn btn-primary m-1.5 shrink-0"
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
                ? "Choose a ready document to ask within it."
                : "Your library is empty. "}
              {!hasDocuments && (
                <Link
                  href="/"
                  className="underline decoration-rule-strong underline-offset-4 hover:decoration-accent"
                >
                  Upload a PDF first
                </Link>
              )}
            </p>
          )}
        </div>
      </form>

      {selectedCitation && (
        <CitationDrawer citation={selectedCitation} onClose={closeCitation} />
      )}
    </div>
  );
}

function EvidenceRail({
  messages,
  onOpen,
}: {
  messages: Turn[];
  onOpen: (citation: Citation) => void;
}) {
  const citations: Citation[] = [];
  for (const turn of messages) {
    if (turn.role === "assistant") citations.push(...turn.answered.citations);
  }
  if (citations.length === 0) {
    return (
      <p className="mt-2 max-w-[28ch] text-xs leading-relaxed text-ink-faint">
        Sources for each answer collect here: document, page, and the stored
        quote.
      </p>
    );
  }
  return (
    <ol className="mt-2 max-h-[60vh] overflow-y-auto">
      {citations.map((citation, index) => (
        <li key={`${citation.chunkId}-${index}`}>
          <button
            type="button"
            onClick={() => onOpen(citation)}
            className="flex w-full items-baseline gap-2 border-b border-rule py-2 text-left hover:bg-sunken/60"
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
  );
}
