import { readFileSync } from 'node:fs';
import { startCore } from '@atlas/core';

const server = await startCore({ host: '0.0.0.0', port: 8443, dataDir: '/data',
  apiKeys: [readFileSync('/tls/bootstrap.key', 'utf8')],
  tls: { cert: readFileSync('/tls/cert.pem'), key: readFileSync('/tls/key.pem') } });
process.on('SIGTERM', () => { server.close(); server.closeAllConnections(); });
