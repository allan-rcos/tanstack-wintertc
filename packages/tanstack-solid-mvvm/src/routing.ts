/**
 * What is per router instance: the context, the locale `rewrite` and the
 * site-wide `<head>`.
 *
 * ## The `rewrite` is the URL middleware
 *
 * The router matches the **literal** path, and there is not (nor should there
 * be) a route tree per locale. `input` strips the prefix before matching;
 * `output` puts it back on every outgoing address. `publicHref` keeps what came
 * in, whole — the canonical, the alternates and the ViewModel's links come from
 * it.
 *
 * @packageDocumentation
 */
import type { Logger } from 'wts-logger';

import type { RouterContext } from './context';
import type { LocaleConfig, ShellConfig } from './contract';
import { currentRequestScope } from './request';

/**
 * Whether an address is in another locale than the current one.
 *
 * Such an address loads a new document instead of navigating through the
 * router. The `rewrite` strips the prefix, so `/x` and `/en-US/x` are the SAME
 * route: the screen would stay mounted, with every text in the old locale under
 * the new address, and the `<html lang>` is not re-rendered in the browser.
 *
 * @param locales The app's locales.
 * @param current The locale of the document.
 * @param href    The address, with or without the prefix.
 */
export function changesLocale<L extends string>(
  locales: LocaleConfig<L>,
  current: L,
  href: string,
): boolean {
  return locales.split(href).locale !== current;
}

/**
 * The router pieces, bound to the app's configuration.
 *
 * @param config    What the app handed to `createShell`.
 * @param pageTitle The tab title from the screen's own.
 */
export function createRoutingKit<L extends string, Req extends { log: Logger }, Reason, ErrorVM>(
  config: ShellConfig<L, Req, Reason, ErrorVM>,
  pageTitle: (own: string | undefined) => string,
) {
  const locales = config.locales;

  /**
   * The `context` and `rewrite` of ONE router instance, to spread into
   * `createRouter`.
   *
   * Call it inside `getRouter()`: Start calls that **inside** the request
   * scope, so the request's logger already exists here. One instance per
   * request on the server is what makes it safe for `locale` and `publicHref`
   * to be state closed over by this function.
   */
  function routing(): {
    context: RouterContext<L>;
    rewrite: {
      input: (args: { url: URL }) => URL;
      output: (args: { url: URL }) => URL;
    };
  } {
    let locale: L = locales.default;
    let publicHref = '/';
    const current = currentRequestScope();

    return {
      context: {
        locale: () => locale,
        publicHref: () => publicHref,
        log: current?.log ?? config.fallbackLog('page'),
        requestId: current?.requestId,
      },
      rewrite: {
        input: ({ url }) => {
          publicHref = url.href;
          const split = locales.split(url.pathname);
          locale = split.locale;
          url.pathname = split.path;
          return url;
        },
        output: ({ url }) => {
          if (locale !== locales.default) {
            url.pathname = `/${locale}${url.pathname === '/' ? '' : url.pathname}`;
          }
          return url;
        },
      },
    };
  }

  /**
   * The root route's `head`: every screen's default, the canonical and the
   * locale alternates. Each screen's `head` comes after and wins.
   *
   * No `beforeLoad` on the root, and its absence is measured: its context is
   * dehydrated, and the `Logger` has methods — seroval blows up.
   *
   * @param args The matched route.
   */
  function rootHead(args: { match: { context: unknown } }) {
    const context = args.match.context as RouterContext<L>;
    const href = context.publicHref();
    const site = config.site;

    return {
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { title: pageTitle(undefined) },
        { name: 'description', content: site.description },
        { property: 'og:site_name', content: site.name },
        { property: 'og:type', content: 'website' },
        { property: 'og:locale', content: context.locale().replace('-', '_') },
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
      links: [
        ...(site.icon === undefined ? [] : [{ rel: 'icon', href: site.icon }]),
        { rel: 'canonical', href },
        // The locale lives in the ADDRESS: `/x` and `/en-US/x` are the same
        // content in different languages, and this plus the canonical is what
        // tells the search engine so.
        ...locales.all.map((tag) => ({
          rel: 'alternate',
          hreflang: tag,
          href: locales.switch(href, tag),
        })),
        { rel: 'alternate', hreflang: 'x-default', href: locales.switch(href, locales.default) },
      ],
    };
  }

  return { routing, rootHead };
}
