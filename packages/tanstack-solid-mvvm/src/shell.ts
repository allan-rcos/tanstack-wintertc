/**
 * `createShell` — the whole shell, bound to the contract of ONE app.
 *
 * The app calls it once, in `pages/shell.ts`, and the routes use what it
 * returns:
 *
 * ```ts
 * export const shell = createShell({ site, locales, page, errorScreen, … });
 * export const { screen, toPageInput } = shell;
 * ```
 *
 * The generics come from the configuration: the app's `PageRequest`
 * (`page.request`) reaches the loaders of `screen` and `toPageInput` typed, and
 * the error reason (`page.failure`) reaches the error screen typed.
 *
 * @packageDocumentation
 */
import type { Logger } from 'wts-logger';

import type { ShellConfig } from './contract';
import { createDocumentKit } from './document';
import { createRoutingKit } from './routing';
import { createScreenKit } from './screen';

/**
 * Builds an app's shell.
 *
 * @param config The ViewModel contract and the site's identity.
 */
export function createShell<L extends string, Req extends { log: Logger }, Reason, ErrorVM>(
  config: ShellConfig<L, Req, Reason, ErrorVM>,
) {
  const screens = createScreenKit(config);
  const documents = createDocumentKit(config);
  const routing = createRoutingKit(config, screens.pageTitle);

  return { ...screens, ...documents, ...routing };
}
