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
import { Spinner } from "./spinner";

type Status = DocumentSummary["status"];

const STATUS: Record<Status, { label: string; dot: string; text: string }> = {
  ready: { label: "Ready", dot: "bg-moss", text: "text-ink-soft" },
  processing: {
    label: "Indexing",
    dot: "bg-amber animate-pulse",
    text: "text-ink-soft",
  },
  failed: { label: "Failed", dot: "bg-danger", text: "text-danger" },
  none: { label: "No version", dot: "bg-ink-faint", text: "text-ink-soft" },
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "recently";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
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
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 border border-rule bg-surface px-2 py-0.5 font-mono text-[11px] ${meta.text}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function LibraryView() {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [replacingId, setReplacingId] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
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

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null;
    setNotice("");
    setUploadError("");
    setFile(picked);
    setFileError(picked ? validateFile(picked) ?? "" : "");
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
          ? [response.document, ...previous.filter((d) => d.id !== response.document.id)]
          : [response.document],
      );
      setFile(null);
      setFileError("");
      formRef.current?.reset();
      setNotice("Uploaded. Indexing usually takes a few seconds.");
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

  async function replaceVersion(document: DocumentSummary, event: ChangeEvent<HTMLInputElement>) {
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

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <header className="max-w-2xl">
        <h1 className="font-serif text-4xl tracking-tight sm:text-5xl">Library</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft sm:text-base">
          Upload PDFs, then ask questions whose answers point back to the page
          they came from.
        </p>
      </header>

      <div className="mt-10 grid gap-10 min-[900px]:grid-cols-[minmax(0,1fr)_19rem] min-[900px]:gap-12">
        <section aria-labelledby="documents-heading" className="min-w-0">
          <div className="flex items-baseline justify-between gap-4 border-b border-ink pb-2">
            <h2 id="documents-heading" className="font-serif text-xl">
              Documents
            </h2>
            <span className="font-mono text-xs text-ink-soft" aria-live="polite">
              {documents === null
                ? "Loading"
                : `${documents.length} ${documents.length === 1 ? "document" : "documents"}`}
            </span>
          </div>

          {actionError && (
            <p
              role="alert"
              className="mt-4 border-l-2 border-danger bg-danger/5 px-3 py-2 text-sm text-danger"
            >
              {actionError}
            </p>
          )}

          {loadError && (
            <div className="mt-4 border-l-2 border-danger bg-danger/5 px-3 py-2 text-sm text-danger">
              <p role="alert">{loadError}</p>
              <button
                type="button"
                className="btn btn-quiet mt-1 px-0 py-0 text-xs text-danger underline underline-offset-4"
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
                  <li key={row} className="py-6">
                    <div className="h-5 w-1/2 animate-pulse bg-rule/50" />
                    <div className="mt-3 h-3 w-1/3 animate-pulse bg-rule/40" />
                  </li>
                ))}
              </ul>
              <p className="sr-only" role="status">
                Loading documents
              </p>
            </>
          )}

          {documents !== null && documents.length === 0 && (
            <div className="border-b border-rule py-12">
              <p className="font-serif text-2xl">No documents yet.</p>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
                Add a PDF using the upload panel. As soon as indexing finishes,
                it becomes available to ask questions about.
              </p>
            </div>
          )}

          {documents !== null && documents.length > 0 && (
            <ul className="divide-y divide-rule">
              {documents.map((document) => {
                const confirming = confirmId === document.id;
                const deleting = deletingId === document.id;
                return (
                  <li
                    key={document.id}
                    className="grid gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-6"
                  >
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                        <h3
                          className="min-w-0 truncate font-serif text-lg leading-snug"
                          title={document.name}
                        >
                          {document.name}
                        </h3>
                        <StatusMark status={document.status} />
                      </div>
                      <p className="mt-1.5 font-mono text-[11px] text-ink-faint">
                        {document.pageCount === null
                          ? "page count pending"
                          : `${document.pageCount} ${document.pageCount === 1 ? "page" : "pages"}`}
                        {`, ${document.versionCount} ${document.versionCount === 1 ? "version" : "versions"}`}
                        {`, added ${formatDate(document.createdAt)}`}
                      </p>
                      {document.error && (
                        <p className="mt-2 text-sm leading-relaxed text-danger">
                          Indexing failed: {document.error}
                        </p>
                      )}
                      {document.warnings.length > 0 && (
                        <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                          Extraction notes: {document.warnings.join("; ")}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 sm:justify-end">
                      {confirming ? (
                        <>
                          <span className="text-xs text-ink-soft">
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
                          <input
                            id={`replace-${document.id}`}
                            type="file"
                            accept="application/pdf,.pdf"
                            className="peer sr-only"
                            disabled={replacingId === document.id}
                            onChange={(event) => void replaceVersion(document, event)}
                          />
                          <label
                            htmlFor={`replace-${document.id}`}
                            className={`btn btn-quiet cursor-pointer px-2.5 py-1 text-xs peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-disabled:cursor-not-allowed peer-disabled:opacity-50 ${
                              replacingId === document.id ? "pointer-events-none opacity-50" : ""
                            }`}
                            title="Upload a newer version. It becomes active only after indexing succeeds."
                          >
                            {replacingId === document.id ? "Replacing…" : "Replace"}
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
          className="min-[900px]:sticky min-[900px]:top-24"
        >
          <h2 id="upload-heading" className="font-serif text-xl">
            Add a document
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            PDF, up to 15 MB. Kept private to your account.
          </p>

          <form
            ref={formRef}
            onSubmit={upload}
            className="mt-4 border border-rule bg-surface p-4"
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
              className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 border border-dashed border-rule bg-paper px-4 py-6 text-center transition-colors hover:border-ink/40 peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                className="h-5 w-5 text-ink-soft"
              >
                <path
                  d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="text-sm font-medium">
                {file ? "Choose a different PDF" : "Choose a PDF"}
              </span>
              <span className="font-mono text-[11px] text-ink-faint">
                Up to 15 MB
              </span>
            </label>

            {file && (
              <p className="mt-3 truncate font-mono text-[11px] text-ink-soft" title={file.name}>
                {file.name} — {formatBytes(file.size)}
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

            <p className="mt-3 text-xs leading-relaxed text-ink-faint">
              Indexing runs in the background. The list updates on its own.
            </p>

            {notice && (
              <p role="status" className="mt-2 text-xs text-moss">
                {notice}
              </p>
            )}
          </form>
        </aside>
      </div>
    </div>
  );
}
