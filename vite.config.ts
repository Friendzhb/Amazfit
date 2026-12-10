import path from 'node:path';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: {
    alias: {
      '@zos/ui': path.resolve(__dirname, 'src/zos/ui.ts'),
      '@zos/utils': path.resolve(__dirname, 'src/zos/utils.ts'),
      '@zos/router': path.resolve(__dirname, 'src/zos/router.ts'),
      '@zos/interaction': path.resolve(__dirname, 'src/zos/interaction.ts'),
      '@zos/storage': path.resolve(__dirname, 'src/zos/storage.ts'),
      '@zos/alarm': path.resolve(__dirname, 'src/zos/alarm.ts'),
      '@zos/sensor': path.resolve(__dirname, 'src/zos/sensor.ts'),
      '@zos/display': path.resolve(__dirname, 'src/zos/display.ts'),
      '@zos/ble': path.resolve(__dirname, 'src/zos/ble.ts'),
      '@zos/app': path.resolve(__dirname, 'src/zos/monitorSystem.ts'),
      '@zos/app-service': path.resolve(__dirname, 'src/zos/monitorSystem.ts'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
