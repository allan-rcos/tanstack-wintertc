// The module id → client chunks map, filled at build time by the
// `screenPreload` of `tanstack-wintertc-adapter` (empty in the browser). Each
// screen's `<link rel="modulepreload">` comes from it.
declare module 'virtual:screen-chunks' {
  const chunks: Record<string, string[]>;
  export default chunks;
}
