import { defineConfig } from 'vite-plus';

export default defineConfig({
  // `vp pack` builds what is published. dist/cli.js is the bin, and
  // version_check.ts starts dist/version_refresh.js by its path, so each is
  // an entry. The dependencies stay imports: npm installs them.
  pack: {
    entry: ['src/cli.ts', 'src/version_refresh.ts'],
    // .js, not .mjs: the package is an ES module, and its bin is dist/cli.js.
    fixedExtension: false,
  },
});
