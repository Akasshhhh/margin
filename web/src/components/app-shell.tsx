"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, errorMessage, isUnauthorized } from "@/lib/api";
import type { AuthUser } from "@/lib/types";
import { Spinner } from "./spinner";

function NavLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`border-b-2 px-1 py-5 text-sm transition-colors ${
        active
          ? "border-accent text-ink"
          : "border-transparent text-ink-soft hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .me()
      .then(({ user }) => {
        if (active) setUser(user);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (isUnauthorized(err)) {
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
        <div className="max-w-sm text-center">
          <p className="font-serif text-2xl">Could not open your workspace</p>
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
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-24">
        <p className="font-serif text-2xl tracking-tight">ViralLens</p>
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
    <div className="flex min-h-full flex-1 flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:bg-surface focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-5 px-5 sm:px-8">
          <Link
            href="/"
            className="font-serif text-[1.35rem] leading-none tracking-tight"
          >
            ViralLens
          </Link>
          <nav aria-label="Workspace" className="flex items-center gap-4">
            <NavLink href="/" active={pathname === "/"}>
              Library
            </NavLink>
            <NavLink href="/chat" active={pathname.startsWith("/chat")}>
              Chat
            </NavLink>
          </nav>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            <span
              className="hidden max-w-[14rem] truncate font-mono text-xs text-ink-soft sm:block"
              title={user.email}
            >
              {user.email}
            </span>
            <button
              type="button"
              className="btn btn-quiet"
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
            className="border-t border-danger/30 bg-danger/5 px-5 py-2 text-sm text-danger sm:px-8"
          >
            {signOutError}
          </p>
        )}
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-rule">
        <div className="mx-auto max-w-6xl px-5 py-4 font-mono text-[11px] text-ink-faint sm:px-8">
          Private workspace. Documents are visible only to you.
        </div>
      </footer>
    </div>
  );
}
