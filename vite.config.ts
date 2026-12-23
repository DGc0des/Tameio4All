import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';
import { pwaPlugin } from './build/pwaPlugin.ts';

export default defineConfig({
  plugins: [react(), pwaPlugin(fileURLToPath(new URL('./src/pwa/sw.js', import.meta.url)), fileURLToPath(new URL('./vercel.json', import.meta.url)))],
  // Agent worktrees live under .claude/ and hold their own copy of every test.
  test: { environment: 'node', exclude: [...configDefaults.exclude, '.claude/**'] },
});
