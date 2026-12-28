import { defineConfig, configDefaults } from 'vitest/config';
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';

export default defineConfig({
  base: '/crypto-lab-commit-gate/',
  plugins: [
    pyodideAssets(),
    pythonKit({ fileName: 'commit-gate-python-kit.zip', prefix: 'commit-gate-python-kit' }),
  ],
  // Named, so the page keeps one entry script called index-<hash>.js beside the runner's workers.
  build: { rollupOptions: { input: { index: 'index.html' } } },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
