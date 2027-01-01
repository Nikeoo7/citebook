import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4200),
  // The web app's origin. Only this origin may call the API from a browser (CORS).
  CLIENT_ORIGIN: z.string().default('http://localhost:3200'),
  // Where Ollama listens. It runs on your own computer; this is its default address.
  OLLAMA_URL: z.string().url().default('http://localhost:11434'),
  // Where documents and their search vectors are saved (a MongoDB Atlas connection string). Leave
  // it empty to keep documents in the server's memory: handy for trying things, but they vanish
  // when the server stops. This is a secret: it belongs only in the git-ignored server/.env file.
  MONGODB_URI: z
    .string()
    .optional()
    .transform((value) => (value && value.trim() !== '' ? value.trim() : undefined)),
  // The database inside the cluster. Citebook uses its own, separate from other projects.
  MONGODB_DB: z.string().min(1).default('citebook'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  console.error(`Invalid environment variables:\n${problems.join('\n')}`);
  process.exit(1);
}

export const env = parsed.data;
