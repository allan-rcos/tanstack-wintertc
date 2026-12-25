/**
 * The document and the root route's outcome screens.
 *
 * ## `HydrationScript` in `<head>`, `HeadContent` in `<body>`
 *
 * Both positions are measured, not convention. Without `HydrationScript` in the
 * `<head>`, Solid's `hydrate` breaks with `_$HY` undefined. And `HeadContent`
 * only follows client-side navigation from inside the `<body>`: with the whole
 * document hydrated, it is the only position where the title changes when the
 * route changes.
 *
 * ## `Document` does not run in the browser; `Root` does
 *
 * The `shellComponent` is not re-rendered in the browser: an `onMount` in it
 * never fires. What must run on the client goes in `Root`, the root's
 * `component`.
 *
 * ## IP and `requestId` reread from the `<head>`
 *
 * The document is hydrated, and a value only the server has would vanish. The
 * server writes them into `<meta>` tags and the browser rereads them from the
 * DOM.
 *
 * ## The error screen logs what nobody logged
 *
 * The router catches what blows up in a component, in a `beforeLoad` or in a
 * chunk's `import()`, and hands it to the error screen — without logging, and
 * on the server with status 200. A `PageStatusError` already went through the
 * log in `toPageInput`; anything else is logged here, with the stack, and
 * marked as 500. In the browser, hydrating a server failure does not log it
 * again: the line is already in the log, with the `requestId` the screen cites
 * (see `failureOf`).
 *
 * What the user reads is always the app's error screen. The log messages below
 * are for whoever reads the log, never for the screen.
 *
 * @packageDocumentation
 */
import { HeadContent, Outlet, Scripts, useRouteContext } from '@tanstack/solid-router';
import { createIsomorphicFn } from '@tanstack/solid-start';
import { createMemo, onMount, sharedConfig, type JSX } from 'solid-js';
import { HydrationScript } from 'solid-js/web';
import { InterceptLinks } from 'tanstack-wintertc-adapter/solid';
import type { Logger } from 'wts-logger';

import type { RouterContext } from './context';
import type { HtmlAttributes, ShellConfig } from './contract';
import { failureOf } from './failure';
import { currentRequestScope, metaContent } from './request';
import { changesLocale } from './routing';

/** The `<meta>` that carries the caller's IP to the browser. */
const CLIENT_IP_META = 'mvvm-client-ip';

/** The `<meta>` that carries the request reference to the browser. */
const REQUEST_ID_META = 'mvvm-request-id';

/** The caller's IP, with the SAME value on both sides. */
const clientIpOfRequest = createIsomorphicFn()
  .server((): string | undefined => currentRequestScope()?.clientIp)
  .client((): string | undefined => metaContent(CLIENT_IP_META));

/**
 * The `requestId` of the response the browser is hydrating.
 *
 * In the browser it only holds **during hydration** (`sharedConfig.context`):
 * on a client-side navigation the failure went through no server request, and
 * the document's reference would point at the wrong log line.
 */
const requestIdOfResponse = createIsomorphicFn()
  .server((): string | undefined => currentRequestScope()?.requestId)
  .client((): string | undefined =>
    sharedConfig.context ? metaContent(REQUEST_ID_META) : undefined,
  );

/** The `<html>` attributes the first response already stamped on the DOM. */
function attributesInDom(): HtmlAttributes {
  const html = document.documentElement;
  const dir = html.getAttribute('dir');
  return {
    'data-theme': html.getAttribute('data-theme') ?? undefined,
    class: html.getAttribute('class') ?? undefined,
    dir: dir === 'ltr' || dir === 'rtl' ? dir : undefined,
  };
}

/**
 * The document pieces, bound to the app's configuration.
 *
 * @param config What the app handed to `createShell`.
 */
export function createDocumentKit<L extends string, Req extends { log: Logger }, Reason, ErrorVM>(
  config: ShellConfig<L, Req, Reason, ErrorVM>,
) {
  /**
   * The `<html>` attributes: on the server, the ones the request decides; in
   * the browser, the ones the first response already stamped.
   */
  const htmlAttributes = createIsomorphicFn()
    .server((): HtmlAttributes => config.htmlAttributes?.() ?? {})
    .client((): HtmlAttributes => attributesInDom());

  /**
   * The whole `<html>` — the root's `shellComponent`.
   *
   * @param props The `<body>` content.
   */
  function Document(props: { children: JSX.Element }): JSX.Element {
    const context = useRouteContext({ strict: false }) as () => RouterContext<L>;
    const attributes = htmlAttributes();
    const ip = clientIpOfRequest();
    const requestId = requestIdOfResponse();

    return (
      // Attribute by attribute, no spread: see `HtmlAttributes`.
      <html
        lang={context().locale()}
        data-theme={attributes['data-theme']}
        class={attributes.class}
        dir={attributes.dir}
      >
        <head>
          <HydrationScript />
          {ip === undefined ? null : <meta name={CLIENT_IP_META} content={ip} />}
          {requestId === undefined ? null : <meta name={REQUEST_ID_META} content={requestId} />}
        </head>
        <body>
          <HeadContent />
          {props.children}
          <Scripts />
        </body>
      </html>
    );
  }

  /** The root's `component`: what must run in the browser. */
  function Root(): JSX.Element {
    const context = useRouteContext({ strict: false }) as () => RouterContext<L>;
    onMount(() => config.onClientMount?.({ clientIp: clientIpOfRequest() }));

    return (
      <>
        {/* Another locale is another document: see `changesLocale`. */}
        <InterceptLinks
          reload={(url) => changesLocale(config.locales, context().locale(), url.pathname)}
        />
        <Outlet />
      </>
    );
  }

  /**
   * The error screen of any route.
   *
   * The status comes from the `PageStatusError` the shell threw; anything else
   * is an unexpected failure — 500, logged here.
   *
   * @param props The error the router caught.
   */
  function ErrorView(props: { error: unknown }): JSX.Element {
    const context = useRouteContext({ strict: false }) as () => RouterContext<L>;

    // A memo, not a `const`: the router swaps the `error` without unmounting
    // the screen when another navigation also fails. The memo rebuilds the
    // ViewModel only on that swap — reading `vm()` in the JSX does not rebuild
    // it. For the same reason the logging lives in it: one line per failure.
    const vm = createMemo(() => {
      const failure = failureOf<Reason>(props.error);
      if (!failure.logged) context().log.error('unexpected failure', { error: props.error });

      // The router serves a failure that blew up while rendering as 200.
      const http = currentRequestScope()?.http;
      if (http) http.status = failure.status;

      return config.errorScreen.vm({
        status: failure.status,
        reason: failure.reason,
        url: context().publicHref(),
        reference: requestIdOfResponse(),
        log: context().log.child('errors'),
      });
    });
    const View = config.errorScreen.view;

    return <View vm={vm()} />;
  }

  /** The screen for a route that matched nothing. */
  function NotFoundView(): JSX.Element {
    const context = useRouteContext({ strict: false }) as () => RouterContext<L>;
    const vm = config.errorScreen.vm({
      status: 404,
      reason: undefined,
      url: context().publicHref(),
      reference: requestIdOfResponse(),
      log: context().log.child('errors'),
    });
    const View = config.errorScreen.view;

    return <View vm={vm} />;
  }

  return { Document, Root, ErrorView, NotFoundView };
}
