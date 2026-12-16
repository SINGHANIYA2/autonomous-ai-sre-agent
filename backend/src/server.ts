import { env } from './config/env';
import { createApp } from './app';
import { prisma } from './shared/prisma';
import { getRedisConnection } from './shared/queue';

const app = createApp();

const server = app.listen(env.BACKEND_PORT, () => {
  console.log(`Authoritative SRE Backend listening on http://localhost:${env.BACKEND_PORT}`);
});

async function shutdown() {
  console.log('Shutting down backend...');
  server.close();
  await prisma.$disconnect();
  getRedisConnection().disconnect();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
