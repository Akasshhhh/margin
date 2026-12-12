"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  api,
  errorMessage,
  isUnauthorized,
  MAX_UPLOAD_BYTES,
} from "@/lib/api";
import type { DocumentSummary } from "@/lib/types";
import { DocIcon, Spinner } from "./spinner";

type Status = DocumentSummary["status"];

const STATUS: Record<Status, { label: string; className: string }> = {
  ready: { label: "ready", className: "status-ready" },
  processing: { label: "indexing", className: "status-processing" },
  failed: { label: "failed", className: "status-failed" },
  none: { label: "no version", className: "status-none" },
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function validateFile(file: File): string | null {
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return "That file is not a PDF. Choose a .pdf file.";
  if (file.size === 0) return "That PDF is empty.";
  if (file.size > MAX_UPLOAD_BYTES) return "That PDF is larger than 15 MB.";
  return null;
}

function StatusMark({ status }: { status: Status }) {
  const meta = STATUS[status];
  return (
    <span className={`status-mark ${meta.className}`}>
      {status === "processing" && <Spinner className="h-2.5 w-2.5" />}
      {meta.label}
    </span>
  );
}

export function LibraryView() {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [fileError, setFileError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [notice, setNotice] = useState("");

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const formRef = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await api.listDocuments();
      setDocuments(response.documents);
      setLoadError("");
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setLoadError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listDocuments()
      .then((response) => {
        if (!active) return;
        setDocuments(response.documents);
        setLoadError("");
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isUnauthorized(err)) {
          window.location.replace("/login");
          return;
        }
        setLoadError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, []);

  const anyProcessing =
    documents?.some((document) => document.status === "processing") ?? false;

  useEffect(() => {
    if (!anyProcessing) return;
    const timer = setInterval(() => {
      void load();
    }, 2000);
    return () => clearInterval(timer);
  }, [anyProcessing, load]);

  function acceptFile(picked: File | null) {
    setNotice("");
    setUploadError("");
    setFile(picked);
    setFileError(picked ? (validateFile(picked) ?? "") : "");
  }

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    acceptFile(event.target.files?.[0] ?? null);
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading) return;
    if (!file) {
      setUploadError("Choose a PDF first.");
      return;
    }
    const invalid = validateFile(file);
    if (invalid) {
      setFileError(invalid);
      return;
    }

    setUploading(true);
    setUploadError("");
    setNotice("");
    try {
      const response = await api.uploadDocument(file);
      setDocuments((previous) =>
        previous
          ? [
              response.document,
              ...previous.filter((d) => d.id !== response.document.id),
            ]
          : [response.document],
      );
      setFile(null);
      setFileError("");
      formRef.current?.reset();
      setNotice("Uploaded. Indexing starts now; this list updates on its own.");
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

  async function remove(document: DocumentSummary) {
    setDeletingId(document.id);
    setActionError("");
    try {
      await api.deleteDocument(document.id);
      setDocuments((previous) =>
        previous ? previous.filter((d) => d.id !== document.id) : previous,
      );
      setConfirmId(null);
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setActionError(errorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  async function replaceVersion(
    document: DocumentSummary,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const picked = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!picked) return;
    const invalid = validateFile(picked);
    if (invalid) {
      setActionError(invalid);
      return;
    }
    setReplacingId(document.id);
    setActionError("");
    try {
      const response = await api.uploadDocument(picked, document.id);
      setDocuments((previous) =>
        previous
          ? previous.map((d) => (d.id === document.id ? response.document : d))
          : previous,
      );
    } catch (err) {
      if (isUnauthorized(err)) {
        window.location.replace("/login");
        return;
      }
      setActionError(errorMessage(err));
    } finally {
      setReplacingId(null);
    }
  }

  async function retry(document: DocumentSummary) {
    setRetryingId(document.id);
    setActionError("");
    try {
      const response = await api.retryDocument(document.id);
      setDocuments((previous) =>
        previous
          ? previous.map((d) => (d.id === document.id ? response.document : d))
          : previous,
      );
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

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-10 sm:px-8 sm:pt-14">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3 border-b border-ink pb-4">
        <div>
          <h1 className="type-display">Library</h1>
        </div>
        <p className="max-w-[52ch] pb-1 text-sm leading-relaxed text-ink-soft">
          Every PDF here is yours alone. Ask questions about them in{" "}
          <a
            href="/chat"
            className="text-ink underline decoration-rule-strong underline-offset-4 hover:decoration-accent"
          >
            Chat
          </a>{" "}
          and the answer points back to the page it came from.
        </p>
      </div>

      <div className="mt-8 grid gap-10 min-[900px]:grid-cols-[minmax(0,1fr)_20rem] min-[900px]:gap-14">
        <section aria-labelledby="documents-heading" className="min-w-0">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="documents-heading" className="type-title">
              Documents
            </h2>
            <span className="type-meta" aria-live="polite">
              {documents === null
                ? "loading"
                : `${documents.length} ${documents.length === 1 ? "file" : "files"}`}
            </span>
          </div>

          {actionError && (
            <p
              role="alert"
              className="mt-4 border border-danger/40 bg-accent-tint px-3 py-2 text-sm text-danger"
            >
              {actionError}
            </p>
          )}

          {loadError && (
            <div className="mt-4 border border-danger/40 bg-accent-tint px-3 py-2 text-sm text-danger">
              <p role="alert">{loadError}</p>
              <button
                type="button"
                className="mt-1 text-xs underline underline-offset-4"
                onClick={() => void load()}
              >
                Try again
              </button>
            </div>
          )}

          {documents === null && !loadError && (
            <>
              <ul aria-hidden="true" className="divide-y divide-rule">
                {[0, 1, 2].map((row) => (
                  <li key={row} className="py-5">
                    <div className="h-4 w-1/2 animate-pulse bg-rule/60" />
                    <div className="mt-3 h-3 w-1/4 animate-pulse bg-rule/40" />
                  </li>
                ))}
              </ul>
              <p className="sr-only" role="status">
                Loading documents
              </p>
            </>
          )}

          {documents !== null && documents.length === 0 && (
            <div className="border-b border-rule py-14">
              <p className="font-serif text-2xl">Nothing filed yet.</p>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
                Add a PDF with the panel beside this list. Once indexing
                finishes, you can ask it questions in Chat.
              </p>
            </div>
          )}

          {documents !== null && documents.length > 0 && (
            <ul className="divide-y divide-rule">
              {documents.map((document, index) => {
                const confirming = confirmId === document.id;
                const deleting = deletingId === document.id;
                const replacing = replacingId === document.id;
                const retrying = retryingId === document.id;
                return (
                  <li
                    key={document.id}
                    className="group grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6"
                  >
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-baseline gap-3">
                        <span className="type-meta w-6 shrink-0 text-right">
                          {pad(index + 1)}
                        </span>
                        <DocIcon className="h-4 w-4 shrink-0 self-center text-ink-faint" />
                        <h3
                          className="min-w-0 truncate font-serif text-[1.1rem] leading-snug"
                          title={document.name}
                        >
                          {document.name}
                        </h3>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 pl-[3.75rem]">
                        <StatusMark status={document.status} />
                        <span className="type-meta">
                          <span className="text-ink-soft">
                            {document.pageCount ?? "–"}
                          </span>{" "}
                          {document.pageCount === 1 ? "page" : "pages"}{" "}
                          {" · "}
                          <span className="text-ink-soft">
                            {document.versionCount}
                          </span>{" "}
                          {document.versionCount === 1 ? "version" : "versions"}
                          {document.activeVersion !== null &&
                            ` · active v${document.activeVersion}`}{" "}
                          {" · "}
                          {formatDate(document.createdAt)}
                        </span>
                      </div>
                      {document.error && (
                        <p className="mt-2 pl-[3.75rem] text-sm leading-relaxed text-danger">
                          Indexing failed: {document.error}
                        </p>
                      )}
                      {document.warnings.length > 0 && (
                        <p className="mt-1.5 pl-[3.75rem] text-xs leading-relaxed text-ink-soft">
                          Extraction notes: {document.warnings.join("; ")}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 pl-[3.75rem] sm:justify-end sm:pl-0">
                      {confirming ? (
                        <>
                          <span className="mr-1 text-xs text-ink-soft">
                            Delete permanently?
                          </span>
                          <button
                            type="button"
                            className="btn btn-danger px-2.5 py-1 text-xs"
                            onClick={() => void remove(document)}
                            disabled={deleting}
                          >
                            {deleting && <Spinner className="h-3 w-3" />}
                            {deleting ? "Deleting…" : "Delete"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-quiet px-2.5 py-1 text-xs"
                            onClick={() => setConfirmId(null)}
                            disabled={deleting}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          {document.status === "failed" && (
                            <button
                              type="button"
                              className="btn px-2.5 py-1 text-xs"
                              onClick={() => void retry(document)}
                              disabled={retrying}
                            >
                              {retrying && <Spinner className="h-3 w-3" />}
                              {retrying ? "Retrying…" : "Retry"}
                            </button>
                          )}
                          <input
                            id={`replace-${document.id}`}
                            type="file"
                            accept="application/pdf,.pdf"
                            className="peer sr-only"
                            disabled={replacing}
                            onChange={(event) =>
                              void replaceVersion(document, event)
                            }
                          />
                          <label
                            htmlFor={`replace-${document.id}`}
                            className={`btn btn-quiet cursor-pointer px-2.5 py-1 text-xs peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-disabled:cursor-not-allowed peer-disabled:opacity-50 ${
                              replacing
                                ? "pointer-events-none opacity-50"
                                : ""
                            }`}
                            title="Upload a newer version. It becomes active only after indexing succeeds."
                          >
                            {replacing ? "Replacing…" : "Replace"}
                          </label>
                          <button
                            type="button"
                            className="btn btn-quiet px-2.5 py-1 text-xs"
                            onClick={() => {
                              setConfirmId(document.id);
                              setActionError("");
                            }}
                            aria-label={`Delete ${document.name}`}
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside
          aria-labelledby="upload-heading"
          className="min-[900px]:sticky min-[900px]:top-20 min-[900px]:self-start"
        >
          <h2 id="upload-heading" className="type-title">
            Add a document
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            PDF, up to 15 MB. Kept private to your account.
          </p>

          <form
            ref={formRef}
            onSubmit={upload}
            className="mt-4 border border-rule-strong bg-surface p-4"
          >
            <input
              id="pdf-file"
              name="file"
              type="file"
              accept="application/pdf,.pdf"
              className="peer sr-only"
              onChange={pickFile}
              disabled={uploading}
            />
            <label
              htmlFor="pdf-file"
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragOver(false);
                acceptFile(event.dataTransfer.files?.[0] ?? null);
              }}
              className={`flex min-h-32 cursor-pointer flex-col items-start justify-between gap-6 border border-dashed px-4 py-4 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${
                dragOver
                  ? "border-accent bg-accent-tint"
                  : "border-rule-strong bg-paper hover:border-ink"
              }`}
            >
              <DocIcon className="h-5 w-5 text-ink-soft" />
              <span>
                <span className="block font-serif text-lg leading-snug">
                  {file ? "Choose a different PDF" : "Choose a PDF"}
                </span>
                <span className="type-meta mt-1 block">
                  or drop it here · 15 MB max
                </span>
              </span>
            </label>

            {file && (
              <p
                className="type-meta mt-3 truncate !text-ink-soft"
                title={file.name}
              >
                {file.name} · {formatBytes(file.size)}
              </p>
            )}

            {fileError && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {fileError}
              </p>
            )}

            {uploadError && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {uploadError}
              </p>
            )}

            <button
              type="submit"
              className="btn btn-primary mt-4 w-full"
              disabled={uploading || !file || Boolean(fileError)}
            >
              {uploading && <Spinner />}
              {uploading ? "Uploading…" : "Upload and index"}
            </button>

            {notice && (
              <p role="status" className="mt-3 text-xs leading-relaxed text-good">
                {notice}
              </p>
            )}

            {!notice && (
              <p className="mt-3 text-xs leading-relaxed text-ink-faint">
                Indexing runs in the background. The list updates on its own.
              </p>
            )}
          </form>
        </aside>
      </div>
    </div>
  );
}
