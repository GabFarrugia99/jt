import preact from '@preact/preset-vite';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Simple-login settings from data/config.json (tests can override the hash via env). */
function loginSettings(): { username: string; passwordSha256: string } | null {
  try {
    const login = JSON.parse(readFileSync(new URL('./data/config.json', import.meta.url), 'utf8')).login;
    if (!login?.username || !login?.passwordSha256) return null;
    return {
      username: String(login.username),
      passwordSha256: process.env.JT_LOGIN_PASSWORD_SHA256 || String(login.passwordSha256),
    };
  } catch {
    return null;
  }
}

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
  define: {
    __LOGIN__: JSON.stringify(loginSettings()),
  },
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
