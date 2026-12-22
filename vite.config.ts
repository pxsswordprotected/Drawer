import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { dialkit } from 'dialkit/vite';
import { execFileSync } from 'child_process';
import path from 'path';

// design-system.html is derived from the tokens: written again with every build, watch rebuilds
// included, so it can't go stale
const designSystemPage = (): Plugin => ({
  name: 'design-system-page',
  apply: 'build',
  closeBundle() {
    execFileSync(process.execPath, ['scripts/ds-page.ts'], { cwd: __dirname, stdio: 'inherit' });
  },
});

export default defineConfig(({ mode }) => {
  const plugins = [react()];
  // Debug log (src/shared/debugLog.ts) is compiled in for the dev page and
  // `build:extension:debug`; the normal extension build drops it entirely.
  const define = { __DRAWER_DEBUG__: JSON.stringify(mode !== 'extension') };

  // Background script: its own bundle (an IIFE build takes one entry), written next to the
  // content script by `build:extension`
  if (mode === 'background') {
    return {
      define: { __DRAWER_DEBUG__: 'false' }, // only tabs record the debug log
      publicDir: false as const,
      resolve: {
        alias: {
          '@': path.resolve(__dirname, './src'),
        },
      },
      build: {
        emptyOutDir: false,
        rollupOptions: {
          input: path.resolve(__dirname, 'src/background/index.ts'),
          output: {
            format: 'iife' as const,
            entryFileNames: 'background.js',
            inlineDynamicImports: true,
          },
        },
      },
    };
  }

  // Library: the extension's own page (library.html), written next to the content script by
  // `build:extension`. An extension page loads ES modules, so this is a normal page build.
  if (mode === 'library') {
    return {
      plugins,
      define: { __DRAWER_DEBUG__: 'false' },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, './src'),
        },
      },
      build: {
        emptyOutDir: false,
        rollupOptions: {
          input: path.resolve(__dirname, 'library.html'),
          // Fixed names: rebuilds (watch) overwrite their files instead of piling up hashed copies
          output: {
            entryFileNames: 'assets/[name].js',
            chunkFileNames: 'assets/[name].js',
            assetFileNames: 'assets/[name].[ext]',
          },
        },
      },
    };
  }

  // One of the three extension builds is enough: the content script's
  if (mode === 'extension' || mode === 'extension-debug') {
    return {
      plugins: [...plugins, designSystemPage()],
      define,
      resolve: {
        alias: {
          '@': path.resolve(__dirname, './src'),
        },
      },
      build: {
        cssCodeSplit: false,
        // The content script carries the Geist font as data (see src/content/index.tsx)
        assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? true : undefined),
        rollupOptions: {
          input: path.resolve(__dirname, 'src/content/index.tsx'),
          output: {
            format: 'iife' as const,
            name: 'DrawerContentScript',
            entryFileNames: 'content.js',
            assetFileNames: 'content.[ext]',
            inlineDynamicImports: true,
          },
        },
      },
    };
  }

  // Default: test page dev server
  return {
    define,
    plugins: [
      ...plugins,
      dialkit(), // lets the DialKit panel save into the source; the dev server only
      designSystemPage(),
      {
        name: 'serve-test-page-at-root',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            if (req.url === '/' || req.url?.startsWith('/?')) {
              req.url = '/src/test/index.html';
            }
            next();
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      rollupOptions: {
        input: {
          test: 'src/test/index.html',
        },
      },
    },
  };
});
