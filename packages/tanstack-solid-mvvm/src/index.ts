/**
 * The shell between TanStack Start (Solid) and an MVVM application.
 *
 * Nothing here is business logic: the ViewModel contract comes in through
 * [[createShell]]. The server entry lives in `tanstack-solid-mvvm/server`,
 * apart, because it only exists on the server.
 *
 * @packageDocumentation
 */
export type { RouterContext, ServerContext } from './context';
export type {
  ErrorScreenConfig,
  ErrorScreenProps,
  HtmlAttributes,
  LocaleConfig,
  PageContract,
  PageOutcome,
  RawPageRequest,
  ShellConfig,
  SiteConfig,
} from './contract';
export { PageStatusError, failureOf, type PageFailure } from './failure';
export type { Navigator } from './navigator';
export {
  cookieRelay,
  currentRequestScope,
  requestHeader,
  type CookieRelay,
  type RequestScope,
} from './request';
export { type RouteArgs, type ScreenMeta, type ScreenOptions } from './screen';
export { errorAdapter } from './serialization';
export { createShell } from './shell';
