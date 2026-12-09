import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    // The CLI's colors are part of what the deploy snapshots record.
    env: { FORCE_COLOR: '1' },
    restoreMocks: false,
  },
  fmt: {
    singleQuote: true,
    printWidth: 80,
    sortPackageJson: true,
    ignorePatterns: [
      'dist',
      'package-lock.json',
      '.github',
      // Written by `npm run openapi`, as the server sends it.
      'test/helpers/openapi.json',
      // Generated from it. test/spec.test.ts compares them byte for byte.
      'src/formspree/spec',
    ],
  },
  lint: {
    ignorePatterns: ['dist/**', 'src/formspree/spec/**'],
    // `vp check` also type-checks the project that tsconfig.json describes.
    options: { typeAware: true, typeCheck: true },
  },
  staged: {
    '*': 'vp check --fix',
  },
  // `vp pack` builds what is published. dist/cli.js is the bin, and
  // version_check.ts starts dist/version_refresh.js by its path, so each is
  // an entry. The dependencies stay imports: npm installs them.
  pack: {
    entry: ['src/cli.ts', 'src/version_refresh.ts'],
    // .js, not .mjs: the package is an ES module, and its bin is dist/cli.js.
    fixedExtension: false,
  },
});
