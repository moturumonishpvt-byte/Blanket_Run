// Isolated local build. Never publish this directory.
import { build } from 'vite';
import { resolve } from 'node:path';

await build({
  mode: 'rehearsal',
  resolve: { alias: { 'aws-amplify/auth': resolve('scripts/rehearsal-auth.mjs').replaceAll('\\', '/') } },
  define: {
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api'),
    'import.meta.env.VITE_COGNITO_USER_POOL_ID': JSON.stringify('ap-southeast-2_local'),
    'import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID': JSON.stringify('local'),
  },
  build: { outDir: '.rehearsal', emptyOutDir: false },
});
