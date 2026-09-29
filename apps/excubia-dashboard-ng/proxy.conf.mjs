/**
 * Proxy du serveur de developpement (`ng serve`).
 *
 * Le dev reproduit la production : le navigateur ne parle qu'a SA propre
 * origine, `/api` et `/socket.io` sont relayes vers le backend. Plus de CORS a
 * configurer, et le code ne distingue plus les deux environnements.
 *
 * Cible surchargeable : dans le conteneur de dev, `localhost` designe le
 * conteneur lui-meme (voir docker-compose.dev.yml).
 */
const target = process.env.API_PROXY_TARGET ?? 'http://localhost:3001';

export default {
  '/api': {
    target,
    changeOrigin: true,
    // Le backend n'a pas de prefixe /api — c'est nginx qui le retire en production.
    pathRewrite: { '^/api': '' },
  },
  '/socket.io': {
    target,
    changeOrigin: true,
    ws: true,
  },
};
