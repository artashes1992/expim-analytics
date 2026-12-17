import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// base: './' — сборка открывается и с корня домена (Vercel), и из подпапки (GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', sourcemap: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
