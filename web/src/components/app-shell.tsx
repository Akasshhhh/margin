"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api, errorMessage, isUnauthorized } from "@/lib/api";
import type { AuthUser } from "@/lib/types";
import { Spinner } from "./spinner";

// Cached across route changes: opening /c/<id> mounts a new AppShell, and
// without this every chat switch blanks the screen with the loading state.
let cachedUser: AuthUser | null = null;

export function AppShell({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(cachedUser);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .me()
      .then(({ user }) => {
        cachedUser = user;
        if (active) setUser(user);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isUnauthorized(err)) {
          cachedUser = null;
          window.location.replace("/login");
        } else {
          setError(errorMessage(err));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      await api.logout();
      cachedUser = null;
      // Full reload so no cached route or component state outlives the session.
      window.location.replace("/login");
    } catch (err) {
      setSignOutError(errorMessage(err));
      setSigningOut(false);
    }
  }

  if (error) {
    return (
      <main className="flex flex-1 items-center justify-center px-6 py-24">
        <div className="max-w-sm">
          <p className="type-title">Could not open your workspace</p>
          <p role="alert" className="mt-2 text-sm text-ink-soft">
            {error}
          </p>
          <button
            type="button"
            className="btn btn-primary mt-6"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="flex flex-1 flex-col items-start justify-center gap-4 px-6 py-24 sm:items-center">
        <p className="font-serif text-2xl tracking-tight">Margin</p>
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          <Spinner />
          Opening your workspace
        </p>
        <span className="sr-only" role="status">
          Checking your session
        </span>
      </main>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:bg-surface focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>
      <header className="shrink-0 border-b border-rule bg-paper">
        <div className="flex h-14 items-center gap-6 px-4 sm:px-6">
          <Link
            href="/"
            className="flex min-h-10 items-center gap-2 font-serif text-[1.2rem] leading-none tracking-tight"
          >
            Margin
            <span aria-hidden="true" className="mt-0.5 h-1.5 w-1.5 rounded-full bg-accent" />
          </Link>
          <div className="ml-auto flex min-w-0 items-center gap-3">
            <span
              className="type-meta hidden max-w-[16rem] truncate sm:block"
              title={user.email}
            >
              {user.email}
            </span>
            <button
              type="button"
              className="btn btn-quiet min-h-10"
              onClick={signOut}
              disabled={signingOut}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
        {signOutError && (
          <p
            role="alert"
            className="border-t border-danger/30 bg-accent-tint px-4 py-2 text-sm text-danger sm:px-6"
          >
            {signOutError}
          </p>
        )}
      </header>
      <main id="main" className="flex min-h-0 flex-1 flex-col">
        {children}
      </main>
    </div>
  );
}
