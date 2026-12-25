/**
 * The Solid bridge the app needs and TanStack does not provide.
 *
 * A single item today: making a plain `<a href>` navigate through the router.
 * It is what Vike did on its own with `clientRouting: true`, and it is what
 * keeps the View from knowing the router — this project's layer dependency
 * rule.
 *
 * @packageDocumentation
 */

import { useRouter } from '@tanstack/solid-router';
import { onCleanup, onMount } from 'solid-js';

/**
 * Makes a plain `<a href>` navigate through the router.
 *
 * TanStack only intercepts `<Link>`, and this project's View uses plain anchors
 * because the ViewModel builds the `href`s and knows no route. One listener on
 * the `document`, on the bubbling phase, covers every screen without any of
 * them needing to know.
 *
 * ## Where to put it, and where NOT to
 *
 * In the root route's `component`. **Not** in the `shellComponent`: it is not
 * re-rendered in the browser, so its `onMount` never fires and the listener is
 * never installed — navigation keeps working, only reloading the whole
 * document on every click, which is the kind of regression that passes an SSR
 * test.
 *
 * ## What it lets through, on purpose
 *
 * Clicks with a modifier (open in a new tab), `target`, `download`, links to
 * another origin and the ones `reload` names. In all of them the browser does
 * the right thing and intercepting would break it.
 *
 * @param props.reload Whether an address of this origin must load a new
 *   document instead of navigating through the router.
 */
export function InterceptLinks(props: { reload?: (url: URL) => boolean }): null {
  const router = useRouter();

  onMount(() => {
    const onClick = (event: MouseEvent): void => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as Element | null)?.closest('a');
      if (!anchor) return;
      if (anchor.target || anchor.hasAttribute('download')) return;
      if (anchor.origin !== location.origin) return;
      if (props.reload?.(new URL(anchor.href))) return;

      event.preventDefault();
      router.history.push(anchor.pathname + anchor.search + anchor.hash);
    };

    document.addEventListener('click', onClick);
    onCleanup(() => document.removeEventListener('click', onClick));
  });

  return null;
}
