import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    cors: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4180,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined;
          }
          if (id.includes('@firebase/firestore') || id.includes('firebase/firestore')) {
            if (id.includes('index.esm') || id.includes('/firebase/firestore')) {
              return 'firebase-firestore-api';
            }
            return 'firebase-firestore-engine';
          }
          if (id.includes('@firebase/auth') || id.includes('firebase/auth')) {
            return 'firebase-auth';
          }
          if (id.includes('@firebase/ai') || id.includes('firebase/ai')) {
            return 'firebase-ai';
          }
          if (id.includes('@firebase/') || id.includes('/firebase/')) {
            return 'firebase-core';
          }
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
            return 'react-vendor';
          }
          if (id.includes('lucide-react')) {
            return 'ui-icons';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    env: {
      VITE_FIREBASE_API_KEY: '',
      VITE_FIREBASE_PROJECT_ID: '',
      VITE_FIREBASE_APP_ID: '',
    },
    restoreMocks: true,
    clearMocks: true,
  },
});
