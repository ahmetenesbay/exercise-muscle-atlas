import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
  test: {
    include: ['tools/tests/**/*.test.mjs', 'src/tests/**/*.test.js'],
    // 141 hareketi tarayan testler tam koşuda 5 sn varsayılanını aşabiliyor.
    testTimeout: 20000,
    // İşlemcinin küçük bir kısmını kullan (12 çekirdekte 2 işçi).
    maxWorkers: 2,
  },
});
