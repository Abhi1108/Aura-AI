const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

module.exports = {
  apps: [
    {
      name: 'aura-api',
      cwd: ROOT_DIR,
      script: 'pnpm',
      args: '--filter @aura/api start',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '512M',
      kill_timeout: 5000,
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      name: 'aura-worker',
      cwd: ROOT_DIR,
      script: 'pnpm',
      args: '--filter @aura/worker start',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '384M',
      kill_timeout: 5000,
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      name: 'aura-web',
      cwd: ROOT_DIR,
      script: 'pnpm',
      args: '--filter @aura/web start',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '768M',
      kill_timeout: 5000,
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
      },
    },
  ],
};
