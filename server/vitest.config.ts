import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Set before the app code loads, so tests never read a real .env file.
    env: {
      NODE_ENV: 'test',
      CLIENT_ORIGIN: 'http://localhost:3200',
      // Nothing listens here, so a test can never talk to a real Ollama by accident.
      OLLAMA_URL: 'http://127.0.0.1:1',
      // Tests must never touch a real database, not even one the developer has set up.
      MONGODB_URI: '',
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/scripts/**'],
    },
  },
});
