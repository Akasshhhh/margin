"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { api, errorMessage, isUnauthorized } from "@/lib/api";
import type { Citation, DocumentSummary } from "@/lib/types";
import { Spinner } from "./spinner";

type Scope = "all" | "document";

type Turn = {
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  refused?: boolean;
};

function CitationDrawer({
  citation,
  onClose,
}: {
  citation: Citation;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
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
        className="absolute inset-0 h-full w-full cursor-default bg-ink/30"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="citation-heading"
        className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col border-l border-rule bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-rule px-5 py-3">
          <h2 id="citation-heading" className="font-serif text-lg">
            Source
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-quiet px-2 py-1"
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
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-6">
          <p className="font-mono text-xs text-ink-soft">Page {citation.page}</p>
          <h3 className="mt-1.5 font-serif text-2xl leading-snug">
            {citation.documentName}
          </h3>
          <blockquote className="mt-6 border-l-2 border-accent pl-4 font-serif text-[1.02rem] leading-7 text-ink">
            {citation.quote}
          </blockquote>
          <p className="mt-8 text-xs leading-relaxed text-ink-faint">
            Quoted exactly as stored when the answer was generated.
          </p>
        </div>
      </aside>
    </div>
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
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const readyDocuments =
    documents?.filter((document) => document.status === "ready") ?? [];
  const hasDocuments = (documents?.length ?? 0) > 0;
  const canAsk = scope === "all" ? hasDocuments : Boolean(documentId);

  const applyDocuments = useCallback((next: DocumentSummary[]) => {
    setDocuments(next);
    setDocumentsError("");
    setDocumentId((current) => {
      const stillReady = next.some(
        (document) => document.id === current && document.status === "ready",
      );
      return stillReady
        ? current
        : (next.find((document) => document.status === "ready")?.id ?? "");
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

  const closeCitation = useCallback(() => setSelectedCitation(null), []);

  const resetConversation = useCallback(() => {
    setMessages([]);
    setConversationId(null);
    setChatError("");
  }, []);

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || pending) return;

    if (scope === "document" && !documentId) {
      setChatError("Choose a ready document first.");
      return;
    }

    setMessages((previous) => [
      ...previous,
      { role: "user", content: trimmed, citations: [] },
    ]);
    setQuestion("");
    setPending(true);
    setChatError("");

    try {
      const response = await api.chat({
        question: trimmed,
        documentId: scope === "document" ? documentId : null,
        conversationId,
      });
      setConversationId(response.conversationId);
      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: response.answer,
          citations: response.citations,
          refused: response.refused,
        },
      ]);
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setMessages((previous) => previous.slice(0, -1));
      setQuestion(trimmed);
      setChatError(errorMessage(err));
      inputRef.current?.focus();
    } finally {
      setPending(false);
    }
  }

  function onComposerKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  function newConversation() {
    setMessages([]);
    setConversationId(null);
    setQuestion("");
    setChatError("");
    inputRef.current?.focus();
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-5">
        <div>
          <h1 className="font-serif text-4xl tracking-tight sm:text-5xl">Chat</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
            Answers come only from your documents, with the source page
            attached.
          </p>
        </div>
        {messages.length > 0 && (
          <button type="button" className="btn btn-quiet" onClick={newConversation}>
            New conversation
          </button>
        )}
      </header>

      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div
          role="group"
          aria-label="Answer scope"
          className="inline-flex border border-rule bg-surface p-0.5"
        >
          <button
            type="button"
            aria-pressed={scope === "all"}
            onClick={() => {
              if (scope !== "all") resetConversation();
              setScope("all");
              setChatError("");
            }}
            className={`px-3 py-1.5 text-sm transition-colors ${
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
            disabled={readyDocuments.length === 0}
            onClick={() => {
              if (scope !== "document") resetConversation();
              setScope("document");
              setChatError("");
            }}
            className={`px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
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
            {readyDocuments.length > 0 ? (
              <label className="flex items-center gap-2 text-xs text-ink-soft">
                Document
                <select
                  value={documentId}
                  onChange={(event) => {
                    resetConversation();
                    setDocumentId(event.target.value);
                  }}
                  className="field max-w-[17rem] py-1.5 text-sm"
                >
                  {readyDocuments.map((document) => (
                    <option key={document.id} value={document.id}>
                      {document.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="text-xs text-ink-soft">
                No indexed documents yet.{" "}
                <Link
                  href="/"
                  className="underline decoration-rule underline-offset-4 hover:decoration-accent"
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
          <span className="flex items-center gap-2 font-mono text-[11px] text-ink-faint">
            <Spinner className="h-3 w-3" />
            loading documents
          </span>
        )}
      </div>

      {documentsError && (
        <div className="mt-4 border-l-2 border-danger bg-danger/5 px-3 py-2 text-sm text-danger">
          <p role="alert">{documentsError}</p>
          <button
            type="button"
            className="btn btn-quiet mt-1 px-0 py-0 text-xs text-danger underline underline-offset-4"
            onClick={() => void loadDocuments()}
          >
            Try again
          </button>
        </div>
      )}

      <div
        aria-live="polite"
        aria-relevant="additions"
        className="mt-8 min-h-[16rem] space-y-8"
      >
        {messages.length === 0 && !pending && (
          <div className="border-y border-rule py-12">
            <p className="font-serif text-2xl">Ask a question to begin.</p>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
              Start with something specific: a section, a figure, a date. If the
              answer is not in your documents, you will be told so instead of
              being given a guess.
            </p>
          </div>
        )}

        {messages.map((turn, index) =>
          turn.role === "user" ? (
            <div key={`${index}-user`} className="flex justify-end">
              <div className="max-w-[85%] border-l-2 border-accent bg-surface px-4 py-3 text-[0.95rem] leading-relaxed whitespace-pre-wrap">
                <span className="sr-only">You asked: </span>
                {turn.content}
              </div>
            </div>
          ) : (
            <article key={`${index}-assistant`} className="max-w-[68ch]">
              <span className="sr-only">Answer: </span>
              {turn.refused ? (
                <div className="border-l-2 border-danger bg-danger/5 px-4 py-3">
                  <p className="font-serif text-lg">Not found in your documents</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                    Nothing indexed matches this question. Try different wording,
                    or add the document that covers it.
                  </p>
                </div>
              ) : (
                <p className="text-[0.98rem] leading-7 whitespace-pre-wrap">
                  {turn.content}
                </p>
              )}

              {turn.citations.length > 0 && (
                <div
                  role="group"
                  aria-label="Sources for this answer"
                  className="mt-3 flex flex-wrap gap-2"
                >
                  {turn.citations.map((citation, citationIndex) => (
                    <button
                      key={`${citation.chunkId}-${citationIndex}`}
                      type="button"
                      onClick={() => setSelectedCitation(citation)}
                      aria-label={`Open source: ${citation.documentName}, page ${citation.page}`}
                      className="inline-flex max-w-[18rem] items-center gap-2 border border-rule bg-surface px-2.5 py-1 text-left text-xs transition-colors hover:border-accent"
                    >
                      <span className="shrink-0 font-mono text-[11px] text-accent">
                        p.{citation.page}
                      </span>
                      <span className="truncate">{citation.documentName}</span>
                    </button>
                  ))}
                </div>
              )}
            </article>
          ),
        )}

        {pending && (
          <div className="flex items-center gap-3 text-sm text-ink-soft" role="status">
            <Spinner />
            Searching your documents…
          </div>
        )}

        <div ref={endRef} />
      </div>

      {chatError && (
        <p
          role="alert"
          className="mt-6 border-l-2 border-danger bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          {chatError}
        </p>
      )}

      <form
        onSubmit={(event) => void submit(event)}
        className="mt-8 border-t border-rule pt-5"
      >
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <textarea
            id="question"
            ref={inputRef}
            rows={2}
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
            className="field min-h-16 resize-y"
          />
          <button
            type="submit"
            className="btn btn-primary w-full sm:w-auto"
            disabled={pending || !question.trim() || !canAsk}
          >
            {pending && <Spinner />}
            {pending ? "Asking…" : "Ask"}
          </button>
        </div>
        <p id="composer-hint" className="mt-2 font-mono text-[11px] text-ink-faint">
          Enter sends, Shift + Enter adds a line.
        </p>
        {!canAsk && documents !== null && !documentsError && (
          <p className="mt-2 text-xs text-ink-soft">
            {hasDocuments
              ? "Choose a ready document to ask within it."
              : "Your library is empty. "}
            {!hasDocuments && (
              <Link
                href="/"
                className="underline decoration-rule underline-offset-4 hover:decoration-accent"
              >
                Upload a PDF first
              </Link>
            )}
          </p>
        )}
      </form>

      {selectedCitation && (
        <CitationDrawer citation={selectedCitation} onClose={closeCitation} />
      )}
    </div>
  );
}
