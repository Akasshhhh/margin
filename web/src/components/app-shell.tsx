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
      className={`relative flex h-full items-center font-serif text-[15px] transition-colors ${
        active ? "text-ink" : "text-ink-soft hover:text-ink"
      }`}
    >
      {children}
      {active && (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 -bottom-px h-px bg-accent"
        />
      )}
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
        <div className="mx-auto flex h-14 max-w-6xl items-stretch gap-6 px-4 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 font-serif text-[1.2rem] leading-none tracking-tight"
          >
            ViralLens
            <span
              aria-hidden="true"
              className="mt-0.5 h-1.5 w-1.5 bg-accent"
            />
          </Link>
          <nav
            aria-label="Workspace"
            className="flex items-stretch gap-5 text-[15px]"
          >
            <NavLink href="/" active={pathname === "/"}>
              Library
            </NavLink>
            <NavLink href="/chat" active={pathname.startsWith("/chat")}>
              Chat
            </NavLink>
          </nav>
          <div className="ml-auto flex min-w-0 items-center gap-3">
            <span
              className="type-meta hidden max-w-[16rem] truncate !text-xs sm:block"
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
            className="border-t border-danger/30 bg-accent-tint px-4 py-2 text-sm text-danger sm:px-8"
          >
            {signOutError}
          </p>
        )}
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap items-baseline justify-between gap-2 px-4 py-3 sm:px-8">
          <span className="type-meta">
            Private workspace. Documents are visible only to you.
          </span>
          <span className="type-meta">Answers cite the page they came from.</span>
        </div>
      </footer>
    </div>
  );
}
