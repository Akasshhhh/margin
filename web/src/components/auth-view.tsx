"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage, isUnauthorized } from "@/lib/api";
import { Spinner } from "./spinner";

type Mode = "login" | "signup";

// Public demo credentials, matching server/src/seed.ts. Not secrets.
const DEMO_EMAIL = "demo@margin.app";
const DEMO_PASSWORD = "margin-demo";

export function AuthView({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .me()
      .then(() => {
        if (active) router.replace("/");
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (!isUnauthorized(err)) setError(errorMessage(err));
        setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function authenticate(targetEmail: string, targetPassword: string) {
    if (submitting) return;
    setSubmitting(true);
    setError("");
    try {
      if (mode === "signup") await api.signup(targetEmail, targetPassword);
      else await api.login(targetEmail, targetPassword);
      router.replace("/");
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = email.trim();
    if (!trimmed || !password) {
      setError("Enter your email and password.");
      return;
    }
    await authenticate(trimmed, password);
  }

  async function signInToDemo() {
    if (submitting) return;
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    await authenticate(DEMO_EMAIL, DEMO_PASSWORD);
  }

  const isSignup = mode === "signup";

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b border-rule">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center px-4 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 font-serif text-[1.2rem] leading-none tracking-tight"
          >
            Margin
            <span aria-hidden="true" className="mt-0.5 h-1.5 w-1.5 bg-accent" />
          </Link>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-12 px-4 pb-24 pt-12 sm:px-8 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-20 lg:pt-24">
        <section aria-labelledby="auth-intro" className="max-w-xl">
          <h1 id="auth-intro" className="type-display">
            Your documents,
            <br />
            answerable.
          </h1>
          <p className="mt-5 max-w-[44ch] font-serif text-lg leading-relaxed text-ink-soft">
            Upload a contract, a policy, a manual. Ask it a question. Get the
            answer, and the page it came from.
          </p>

          <dl className="mt-10 hidden max-w-md grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 border-t border-ink pt-4 text-sm sm:grid">
            <dt className="type-meta pt-0.5">private</dt>
            <dd>Only you can open what you upload or ask.</dd>
            <dt className="type-meta pt-0.5">cited</dt>
            <dd>Every answer points to a document and a page.</dd>
            <dt className="type-meta pt-0.5">versioned</dt>
            <dd>A replaced PDF answers with its new content only.</dd>
          </dl>
        </section>

        <section
          aria-labelledby="auth-heading"
          className="lg:border-l lg:border-rule lg:pl-12 lg:pt-1"
        >
          {checking ? (
            <div className="flex items-center gap-2 pt-10 text-sm text-ink-soft">
              <Spinner />
              Checking your session
            </div>
          ) : (
            <>
              <h2 id="auth-heading" className="type-title text-[1.5rem]">
                {isSignup ? "Create your account" : "Sign in"}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                {isSignup
                  ? "A private workspace for your PDFs. Nothing you upload is shared."
                  : "Open your document workspace to upload, read, and ask questions."}
              </p>

              {!isSignup && (
                <div className="mt-6 rounded-sm border border-rule-strong bg-surface p-4">
                  <p className="type-meta">Try the live demo</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                    Two seeded PDFs and an example chat. No signup needed.
                  </p>
                  <button
                    type="button"
                    className="btn mt-3 w-full"
                    onClick={() => void signInToDemo()}
                    disabled={submitting}
                  >
                    Use demo account
                  </button>
                </div>
              )}

              <form
                onSubmit={submit}
                className="mt-7 border-t border-ink pt-6"
                noValidate
              >
                <div>
                  <label htmlFor="email" className="type-meta block !text-xs">
                    Email
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    disabled={submitting}
                    className="field mt-1.5"
                    placeholder="you@example.com"
                  />
                </div>

                <div className="mt-5">
                  <label htmlFor="password" className="type-meta block !text-xs">
                    Password
                  </label>
                  <input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    required
                    minLength={isSignup ? 8 : undefined}
                    aria-describedby={isSignup ? "password-hint" : undefined}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={submitting}
                    className="field mt-1.5"
                    placeholder={isSignup ? "At least 8 characters" : "Your password"}
                  />
                  {isSignup && (
                    <p id="password-hint" className="type-meta mt-1.5">
                      At least 8 characters.
                    </p>
                  )}
                </div>

                {error && (
                  <p
                    role="alert"
                    className="mt-5 border border-danger/40 bg-accent-tint px-3 py-2 text-sm text-danger"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="btn btn-primary mt-7 w-full"
                  disabled={submitting}
                >
                  {submitting && <Spinner />}
                  {submitting
                    ? isSignup
                      ? "Creating account…"
                      : "Signing in…"
                    : isSignup
                      ? "Create account"
                      : "Sign in"}
                </button>
              </form>

              <p className="mt-6 text-sm text-ink-soft">
                {isSignup ? "Already have an account?" : "New to Margin?"}{" "}
                <Link
                  href={isSignup ? "/login" : "/signup"}
                  className="text-ink underline decoration-rule-strong decoration-1 underline-offset-4 hover:decoration-accent"
                >
                  {isSignup ? "Sign in" : "Create an account"}
                </Link>
              </p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
