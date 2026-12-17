/**
 * What the app hands to the shell: its ViewModel contract and what is identity
 * (site name, locales, error screen).
 *
 * The shell imports nothing from the app. Each project has its own
 * `PageRequest`, its own way of deciding what a failure means and its own
 * error screen; what repeats across projects — how those three are wired to
 * the router — lives here. The wiring is **one** `createShell(config)`, in the
 * app's `pages/shell.ts`.
 *
 * @packageDocumentation
 */
import type { Component } from 'solid-js';
import type { Logger } from 'wts-logger';

import type { CookieRelay } from './request';

// The navigation boundary has its own module, because the reason it is not a
// field of the request is longer than the type: see `navigator.ts`.
export type { Navigator } from './navigator';

/** What the shell knows about the request, for the app to build its `PageRequest`. */
export interface RawPageRequest {
  /** The headers on the server; `undefined` in the browser. */
  headers: Headers | undefined;
  /** The public URL, **with** the locale prefix and the origin. */
  url: string;
  /** The params of the whole path. */
  params: Record<string, string>;
  /** The request's logger on the server; `undefined` in the browser. */
  log: Logger | undefined;
  /**
   * Returns a `Set-Cookie` to the browser; `undefined` in the browser. An app
   * that renews the session inside a loader **must** wire it: see `cookieRelay`.
   */
  setCookie: CookieRelay | undefined;
}

/** The outcome of a failure, decided by the ViewModel. */
export type PageOutcome<Reason> =
  /** Send the user to another address (the login page, for example). */
  | { readonly kind: 'redirect'; readonly href: string }
  /** Respond with this status and the error screen, with the reason when there is one. */
  | { readonly kind: 'render'; readonly status: number; readonly reason?: Reason };

/** The ViewModel contract: how to build the request and how to read a failure. */
export interface PageContract<Req extends { log: Logger }, Reason> {
  /** Builds the app's `PageRequest`. Its `log` is the one that records the outcome. */
  request: (raw: RawPageRequest) => Req;
  /**
   * Decides what a loader failure means.
   *
   * It receives the request because the outcome can depend on it: sending
   * someone whose session expired to the login page needs the address to come
   * back to. An app that does not care takes one parameter and ignores the
   * second.
   */
  failure: (error: unknown, request: Req) => PageOutcome<Reason>;
}

/** What the app's error screen receives about the failure. */
export interface ErrorScreenProps<Reason> {
  status: number;
  /** The reason (403 by role, 410 for a link), when the failure carried one. */
  reason: Reason | undefined;
  /** The public URL where the failure happened. */
  url: string;
  /**
   * The `requestId`, only when the failure came rendered from the server — it
   * is what ties the screen to the log line. A client-side navigation has
   * nothing to cite.
   */
  reference: string | undefined;
  log: Logger;
}

/** What the `<head>` says about the whole site. */
export interface SiteConfig {
  /** The product name: title suffix, `og:site_name`. */
  name: string;
  /** The description for screens that did not set their own. */
  description: string;
  /** The tab icon (asset URL). */
  icon?: string;
  /** The tab title from the screen's own. Default: `Screen · Name`. */
  title?: (own: string | undefined) => string;
}

/** The locales, which live in the URL prefix. */
export interface LocaleConfig<L extends string> {
  all: readonly L[];
  /** The locale without a prefix. */
  default: L;
  /** Splits the locale prefix from the path. */
  split: (pathname: string) => { locale: L; path: string };
  /** The same address in another locale. */
  switch: (href: string, locale: L) => string;
}

/**
 * The app's error screen, shaped like a route screen: the ViewModel factory and
 * the View that receives it.
 *
 * This is where every user-facing word of a failure comes from. The shell
 * renders no text of its own: what the user reads on a 403, a 404 or a 500 is
 * the app's business screen.
 */
export interface ErrorScreenConfig<Reason, VM> {
  /** Builds the screen's ViewModel from the failure. */
  vm: (failure: ErrorScreenProps<Reason>) => VM;
  /** The screen. Import its MODULE, not the barrel: it goes into the entry chunk. */
  view: Component<{ vm: VM }>;
}

/**
 * The `<html>` attributes the request may decide.
 *
 * A CLOSED set, not a `Record`: with free keys the `<html>` would have to be
 * written with a spread, and the spread changes how Solid renders the element —
 * it consumes one extra hydration key on the server, the `<head>` tags come out
 * with keys the browser does not recognize, and the old title stays in the
 * document on every client-side navigation. Measured.
 */
export interface HtmlAttributes {
  'data-theme'?: string;
  class?: string;
  dir?: 'ltr' | 'rtl';
}

/** Everything the app hands to `createShell`. */
export interface ShellConfig<
  L extends string,
  Req extends { log: Logger },
  Reason,
  ErrorVM = unknown,
> {
  site: SiteConfig;
  locales: LocaleConfig<L>;
  page: PageContract<Req, Reason>;
  /** The app's error and 404 screen. */
  errorScreen: ErrorScreenConfig<Reason, ErrorVM>;
  /**
   * The logger where there is no server request: the browser, `vite dev`.
   *
   * @param name The layer's name.
   */
  fallbackLog: (name: string) => Logger;
  /**
   * `<html>` attributes decided by the request — the `data-theme` from a
   * cookie, for example. Runs **only on the server**: in the browser the
   * document already comes stamped and hydration rereads what is in the DOM.
   */
  htmlAttributes?: () => HtmlAttributes;
  /**
   * What runs once in the browser, after mounting.
   *
   * @param origin The IP the server saw, reread from the `<head>`.
   */
  onClientMount?: (origin: { clientIp: string | undefined }) => void;
}
