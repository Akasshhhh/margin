"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage, isUnauthorized } from "@/lib/api";
import { Spinner } from "./spinner";

type Mode = "login" | "signup";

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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = email.trim();
    if (!trimmed || !password) {
      setError("Enter your email and password.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      if (mode === "signup") await api.signup(trimmed, password);
      else await api.login(trimmed, password);
      router.replace("/");
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  const isSignup = mode === "signup";

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="mx-auto w-full max-w-5xl px-5 py-6 sm:px-8">
        <Link
          href="/"
          className="font-serif text-xl leading-none tracking-tight"
        >
          ViralLens
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 justify-center px-5 pb-24 pt-10 sm:px-8 sm:pt-20">
        <div className="w-full max-w-sm">
          {checking ? (
            <div className="flex items-center gap-2 pt-10 text-sm text-ink-soft">
              <Spinner />
              Checking your session
            </div>
          ) : (
            <>
              <h1 className="font-serif text-4xl tracking-tight">
                {isSignup ? "Create your account" : "Sign in"}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                {isSignup
                  ? "A private workspace for your PDFs. Only you can see what you upload or ask."
                  : "Open your document workspace to upload, read, and ask questions."}
              </p>

              <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
                <div>
                  <label
                    htmlFor="email"
                    className="block text-sm font-medium text-ink"
                  >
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

                <div>
                  <label
                    htmlFor="password"
                    className="block text-sm font-medium text-ink"
                  >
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
                    <p id="password-hint" className="mt-1.5 text-xs text-ink-faint">
                      At least 8 characters.
                    </p>
                  )}
                </div>

                {error && (
                  <p
                    role="alert"
                    className="border-l-2 border-danger bg-danger/5 px-3 py-2 text-sm text-danger"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="btn btn-primary w-full"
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
                {isSignup ? "Already have an account?" : "New to ViralLens?"}{" "}
                <Link
                  href={isSignup ? "/login" : "/signup"}
                  className="text-ink underline decoration-rule decoration-1 underline-offset-4 hover:decoration-accent"
                >
                  {isSignup ? "Sign in" : "Create an account"}
                </Link>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
