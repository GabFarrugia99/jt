import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

/**
 * index.html ships the strict production CSP. The dev server needs a little more
 * (HMR websocket, Vite's injected <style> tags), so relax it only when serving.
 */
function devCsp(): Plugin {
  return {
    name: 'jt-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html
        .replace("connect-src 'self' https://api.github.com", "connect-src 'self' ws: wss: https://api.github.com")
        .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'");
    },
  };
}

export default defineConfig({
  root: 'app',
  base: './',
  plugins: [preact(), devCsp()],
  envDir: '..',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
  },
  server: {
    fs: { allow: ['..'] },
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
