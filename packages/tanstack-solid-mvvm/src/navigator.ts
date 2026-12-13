/**
 * The navigation contract — the boundary with the router on the interactive
 * side.
 *
 * ## Why there are two boundaries, and not one
 *
 * The app's `PageRequest` covers the **load** phase: it is born in the loader,
 * serves it, and dies there. Navigating happens later — on a click, already
 * hydrated — and what crosses from that phase to this one is the `PageInput`,
 * which goes through serialization and therefore **cannot carry a function**.
 * Putting a `navigate` on the request would mean either smuggling a function
 * into the dehydrated data (the seroval crash: `[Function: with]`) or holding
 * a router captured at load time, which on the server does not exist yet.
 *
 * So: `PageRequest` for the load, `Navigator` for the interaction. The two hide
 * the router the same way — **by type, not by directory**: what the ViewModel
 * sees is a function, and who wires it to the router is the composition root in
 * `pages/`. No file of the application imports the router.
 *
 * ## Why not a module-level `navigate` exported from here
 *
 * It was considered, in 2026-12-13, and rejected. A function anyone can import
 * reads better at the call site — it is what Vike offered
 * (`import { navigate } from 'vike/client/router'`) — and it would make the
 * glue in a route's `pick` a one-liner. Two reasons it loses:
 *
 * 1. **It puts the coupling back.** Whoever imports it depends on the routing
 *    stack again, which is precisely what receiving the function as a parameter
 *    avoids. An application that imports `navigate` from this package is an
 *    application that cannot be ported without touching the layer that should
 *    not know about routing.
 * 2. **It needs a module-level singleton, which on the server is a defect.**
 *    There is no single router on the server: there is **one per request**, and
 *    that is what makes concurrent SSR correct. A module variable holding "the
 *    router" is the same shape as the naive `AsyncLocalStorage` the adapter's
 *    battery exists to reject — two simultaneous requests, the second
 *    overwrites, and the first navigates with someone else's router. It would
 *    have to be client-only, and then it is a function that exists in half the
 *    runtime.
 *
 * Navigating on the server is not a thing. The equivalent there is to **throw**
 * a `redirect()`, which the router catches — the path `toPageInput` already
 * takes when the app's `PageOutcome` says `redirect`.
 *
 * @packageDocumentation
 */

/**
 * Takes the user to an internal address, without reloading the page.
 *
 * The path arrives **ready and localized** — the ViewModel builds it, and this
 * function only applies it. A screen whose ViewModel receives this never needs
 * a callback prop to navigate: the ViewModel owns the decision, and the View
 * stays a function of its ViewModel.
 *
 * It is optional in every ViewModel that takes it, and that is not defensive:
 * the same ViewModel is built during SSR, where there is nowhere to navigate to
 * because the response is being assembled right now. Absent, the action that
 * would depend on it does not happen — and a `<form method="get">` underneath
 * keeps working, which is the path without JavaScript.
 */
export type Navigator = (href: string) => void;
