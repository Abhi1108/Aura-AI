import { buildApp } from './app';
import { loadEnv } from './config/env';

async function start(): Promise<void> {
  const env = loadEnv();
  const app = await buildApp({ env });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Shutting down Aura API server');
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({
    host: env.API_HOST,
    port: env.API_PORT,
  });
}

start().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
