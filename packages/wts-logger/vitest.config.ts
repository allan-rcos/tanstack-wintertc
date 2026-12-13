/// <reference types="vitest" />

// The package's own config: it is publishable and knows nothing about the
// application, so it inherits nothing from the root — which, by the way,
// excludes `packages/**` from its suite.
//
// `environment: 'node'`, not jsdom: this code must hold on a runtime WITHOUT a
// DOM, and an environment with `document` would hide exactly the mistakes that
// matter here.
export default {
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
};
