import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
  test: {
    include: ['tools/tests/**/*.test.mjs', 'src/tests/**/*.test.js'],
    // Tests scanning 141 exercises can exceed the 5 s default in a full run.
    testTimeout: 20000,
    // Use a small part of the CPU (2 workers on 12 cores): the machine is in use for other things at the same time.
    maxWorkers: 2,
  },
});
