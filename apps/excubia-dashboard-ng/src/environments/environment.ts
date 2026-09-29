import type { Environment } from './environment.model';

export const environment: Environment = {
  production: false,
  // Meme origine relative qu'en production : `ng serve` relaie `/api` et
  // `/socket.io` vers le backend (proxy.conf.mjs).
  apiUrl: '/api',
  socketUrl: '',
};
