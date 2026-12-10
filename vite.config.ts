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
      'build',
      'package-lock.json',
      '.github',
      // Written by `npm run openapi`, as the server sends it.
      'test/helpers/openapi.json',
      // Generated from it. test/spec.test.ts compares them byte for byte.
      'src/formspree/spec',
    ],
  },
  lint: {
    ignorePatterns: ['dist/**', 'build/**', 'src/formspree/spec/**'],
    // `vp check` also type-checks the project that tsconfig.json describes.
    options: { typeAware: true, typeCheck: true },
  },
  staged: {
    '*': 'vp check --fix',
  },
  // `vp pack` builds what is published: dist/cli.js, the bin. The
  // dependencies stay imports: npm installs them.
  // `EXE=1 vp pack` builds build/cli, one executable, instead.
  pack: process.env.EXE
    ? {
        entry: 'src/cli.ts',
        exe: true,
        outDir: 'build',
        // An executable has no node_modules: every dependency goes inside it.
        deps: { alwaysBundle: /./ },
      }
    : {
        entry: 'src/cli.ts',
        // .js, not .mjs: the package is an ES module, and its bin is dist/cli.js.
        fixedExtension: false,
      },
});
