import { readFileSync } from 'node:fs';
import { startCore } from '@atlas/core';

const server = await startCore({ dataDir: '.', host: '127.0.0.1', port: Number(process.argv[2] ?? 0), apiKeys: [],
  mapDataSources: process.env.PYTEST_CURRENT_TEST || process.env.CI ? false : undefined,
  tls: { cert: readFileSync('cert.pem'), key: readFileSync('key.pem') } });
console.log(JSON.stringify(server.address()));
