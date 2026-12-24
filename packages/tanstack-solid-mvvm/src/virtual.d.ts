// The module id → client chunks map, filled at build time by the
// `screenPreload` of `tanstack-wintertc-adapter` (empty in the browser). Each
// screen's `<link rel="modulepreload">` comes from it; `styles` is the content
// of each screen's CSS file, which the server inlines.
declare module 'virtual:screen-chunks' {
  const chunks: Record<string, string[]>;
  export default chunks;
  export const styles: Record<string, string | undefined>;
}
