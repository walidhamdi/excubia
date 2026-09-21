import type { Environment } from './environment.model';

export const environment: Environment = {
  production: true,
  // Servi derriere le meme hote que l'app en production : une origine relative
  // evite de recompiler pour chaque deploiement.
  apiUrl: '/api',
  socketUrl: '',
};
