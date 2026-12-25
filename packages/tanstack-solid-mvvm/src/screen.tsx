/**
 * The screen route: the ViewModel's loader, its factory and the View, wired to
 * the router.
 *
 * ## `screen` returns options, not the route
 *
 * `createRoute({ ...screen({ … }) })`, never `screen(parent, { … })`. Wrapping
 * `createRoute` in a generic helper costs casts and all of the link typing.
 * With the options spread, `createRoute` keeps inferring path, params and
 * `loaderData`, and a `redirect({ to: '/route/that/does/not/exist' })` does not
 * compile.
 *
 * ## This shell does not know what any error means
 *
 * The ViewModel decides (`config.page.failure`). What is left here is the
 * translation: redirect, the router's 404, or the status marked for the server
 * entry and for the error screen. Every loader failure becomes a log line with
 * the `requestId`; what reaches the browser is the status and the reason —
 * never the stack. What blows up outside the loader, the error screen logs.
 *
 * @packageDocumentation
 */
// The virtual module only exists at build time: there is nothing to import at runtime.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./virtual.d.ts" />
import {
  isNotFound,
  isRedirect,
  lazyRouteComponent,
  notFound,
  redirect,
  useLoaderData,
  useNavigate,
  useRouteContext,
} from '@tanstack/solid-router';
import { Show, type Component, type JSX } from 'solid-js';
import screenChunks, { styles as screenStyles } from 'virtual:screen-chunks';
import type { Logger } from 'wts-logger';

import type { RouterContext, ServerContext } from './context';
import type { ShellConfig } from './contract';
import type { Navigator } from './navigator';
import { PageStatusError } from './failure';
import { cookieRelay, requestHeaders } from './request';
import { changesLocale } from './routing';

/** The slice of the loader arguments the shell uses. */
export interface RouteArgs {
  location: { publicHref: string };
  params: Record<string, string>;
  /** Server only. */
  serverContext?: ServerContext;
}

/** What a screen's `<head>` reads from its `PageInput`. */
export interface ScreenMeta {
  title?: string;
  description?: string;
}

/**
 * Whether the value is the router's own signal (redirect/notFound), not a failure.
 *
 * The router's own predicates, not a duck-typed flag: a `redirect()` is a
 * `Response` carrying `options`, with no `isRedirect` field, so a check for
 * that field let every redirect thrown by a loader fall through as a 500.
 */
function isRouterSignal(error: unknown): boolean {
  return isRedirect(error) || isNotFound(error);
}

/** What a screen uses from its ViewModel module. */
export interface ScreenOptions<Req, MM, I extends { meta: ScreenMeta }, VM, M> {
  /** This screen's name in the log. */
  name: string;
  /**
   * `import()` of the ViewModel module — the screen's `*.vm.ts`, never the
   * barrel.
   *
   * On demand for the same reason as the View: imported at the top of the
   * router, it — and with it every screen's Model — would go into the ENTRY
   * chunk. Same literal shape as `view`, so `screenPreload` marks it.
   */
  model: () => Promise<MM>;
  /** The loader inside the ViewModel module. */
  load: (model: MM) => (request: Req) => I | Promise<I>;
  /**
   * The ViewModel factory inside its module. `navigate` exists because most
   * screens navigate without knowing the router; a two-parameter factory fits
   * directly.
   */
  vm: (model: MM) => (input: I, log: Logger, navigate: Navigator) => VM;
  /**
   * `import()` of the screen — what becomes one client chunk per screen.
   *
   * **Exactly** `() => import('…')`, no `.then`: it is the shape
   * `screenPreload` recognizes. Hence the separate `pick`. And the SCREEN's
   * module, not the barrel: the chunk carries the whole graph of what was
   * imported.
   */
  view: () => Promise<M>;
  /** Which export of the module is the screen. */
  pick: (module: M) => Component<{ vm: VM }>;
  /**
   * Rebuilds the ViewModel when the page data changes. An action that changes
   * what the screen itself shows navigates to the same route: the loader runs
   * again, but the component stays, and the old ViewModel would keep the old
   * input.
   */
  remountOnData?: boolean;
  /** `false` on routes whose data only exists in the browser. */
  ssr?: false;
}

/**
 * The screen pieces, bound to the app's contract.
 *
 * @param config What the app handed to `createShell`.
 */
export function createScreenKit<L extends string, Req extends { log: Logger }, Reason, ErrorVM>(
  config: ShellConfig<L, Req, Reason, ErrorVM>,
) {
  const site = config.site;

  /**
   * The tab title, with the product name.
   *
   * @param own The screen's title, when it set one.
   */
  function pageTitle(own: string | undefined): string {
    if (site.title) return site.title(own);
    return own === undefined || own === '' ? site.name : `${own} · ${site.name}`;
  }

  /**
   * Runs the ViewModel's loader and translates the failure for the router.
   *
   * @param args The route loader's arguments.
   * @param load The loader, which receives the app's `PageRequest`.
   */
  async function toPageInput<T>(
    args: RouteArgs,
    load: (request: Req) => T | Promise<T>,
  ): Promise<T> {
    // `publicHref`, not `location.href`: the `rewrite` stripped the locale
    // prefix, and the locale and the links come from the address WITH it.
    const request = config.page.request({
      headers: requestHeaders(),
      url: args.location.publicHref,
      params: args.params,
      log: args.serverContext?.log,
      setCookie: cookieRelay(),
    });

    try {
      return await load(request);
    } catch (error) {
      if (isRouterSignal(error)) throw error;

      const outcome = config.page.failure(error, request);

      // Sending someone who is not signed in to the login page is not a
      // failure: it is the normal path.
      if (outcome.kind === 'redirect') {
        request.log.info('page redirected', { href: outcome.href });
        // `href`, not `to`: the ViewModel builds and localizes the target.
        throw redirect({ href: outcome.href });
      }

      // The log line is the ONLY place where the cause shows up.
      request.log.error('page load failed', { outcome, error });

      if (outcome.status === 404) throw notFound();

      if (args.serverContext) args.serverContext.http.status = outcome.status;
      throw new PageStatusError(outcome.status, outcome.reason);
    }
  }

  /**
   * A screen's `<head>`: title, description, Open Graph and the preload of the
   * View and ViewModel chunks.
   *
   * @param meta    The `PageInput` `meta`, once the loader has resolved.
   * @param imports The `import()`s that `screenPreload` marked with `moduleId`.
   */
  function head(
    meta: ScreenMeta | undefined,
    imports: ReadonlyArray<() => Promise<unknown>>,
  ): {
    meta: Array<Record<string, string>>;
    links: Array<Record<string, string>>;
    styles: Array<Record<string, string>>;
  } {
    const title = pageTitle(meta?.title);
    const description = meta?.description ?? site.description;
    const chunks = new Set(
      imports.flatMap((load) => screenChunks[(load as { moduleId?: string }).moduleId ?? ''] ?? []),
    );

    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: description },
      ],
      links: [...chunks]
        .filter((href) => !href.endsWith('.css'))
        .map((href) => ({ rel: 'modulepreload', href })),
      // The screen's CSS Modules, inline: the router writes route `styles`
      // AFTER the global stylesheet, so they keep winning ties against Bulma,
      // and the first paint already has them (see `screenPreload`).
      styles: [...chunks].flatMap((href) => {
        const children = screenStyles[href];
        return children === undefined ? [] : [{ 'data-href': href, children }];
      }),
    };
  }

  /**
   * A screen route's options, to spread into `createRoute`.
   *
   * @param options The ViewModel, the loader, the factory, the screen and the remount.
   */
  function screen<MM, I extends { meta: ScreenMeta }, VM, M>(
    options: ScreenOptions<Req, MM, I, VM, M>,
  ) {
    // The `component` IS the `lazyRouteComponent`. Wrapped in a component, the
    // router does not preload it before rendering and the SSR comes out empty.
    const component = lazyRouteComponent(() =>
      Promise.all([options.view(), options.model()]).then(([module, model]) => ({
        default: (): JSX.Element => {
          const View = options.pick(module);
          const factory = options.vm(model);
          // `strict: false` is the price of `screen` not knowing the route.
          // The type is still checked by the generics: `I` comes from `load`.
          const data = useLoaderData({ strict: false }) as () => I;
          const context = useRouteContext({ strict: false }) as () => RouterContext<L>;
          const navigate = useNavigate();

          const log = context()
            .log.child(options.name)
            .with({ requestId: context().requestId, route: context().publicHref() });
          const go: Navigator = (href) => {
            if (changesLocale(config.locales, context().locale(), href)) location.assign(href);
            else void navigate({ href });
          };

          // ONCE per mount, in a `const`: `vm={factory(data())}` in the JSX
          // becomes a getter in Solid and rebuilds the ViewModel on every read.
          const mount = (input: I): JSX.Element => {
            const vm = factory(input, log, go);
            return <View vm={vm} />;
          };

          if (!options.remountOnData) return mount(data());

          // `keyed` on the LEAF: new data, new ViewModel. On a layout it would
          // tear down the `<Outlet />`.
          return (
            <Show when={data()} keyed>
              {(input) => mount(input)}
            </Show>
          );
        },
      })),
    );

    return {
      // Without this the loader does NOT run again when only the search changes.
      loaderDeps: ({ search }: { search: Record<string, unknown> }) => search,
      loader: async (args: unknown) => {
        const model = await options.model();
        return toPageInput(args as RouteArgs, options.load(model));
      },
      head: ({ loaderData }: { loaderData?: I }) =>
        head(loaderData?.meta, [options.view, options.model]),
      component,
      ...(options.ssr === false ? { ssr: false as const } : {}),
    };
  }

  return { screen, toPageInput, pageTitle };
}
