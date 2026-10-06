import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Server, ServerOptions } from 'socket.io';
import type Redis from 'ioredis';
import type { RedisClient } from './redis.tokens';

/**
 * socket.io a travers Redis : un evenement emis sur un replica atteint les
 * navigateurs connectes aux AUTRES.
 *
 * Sans cet adaptateur, `server.to(room).emit(...)` ne parcourt que les sockets
 * du processus courant. Or c'est le processus qui INGERE qui emet presque tout
 * (`machine:update`, `event:new`, `ticket:new`...) : avec deux replicas
 * derriere un repartiteur, la moitie des ecrans n'aurait plus aucun temps
 * reel, sans la moindre erreur.
 *
 * Sans Redis : l'adaptateur en memoire de socket.io, comme avant.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly adapter?: ReturnType<typeof createAdapter>;
  private readonly clients: Redis[] = [];

  constructor(app: INestApplicationContext, redis: RedisClient) {
    super(app);
    if (!redis) return;
    // File hors-ligne ACTIVE sur ces deux connexions, contrairement au client
    // principal : l'adaptateur publie sans `catch`, et une commande refusee
    // par un client deconnecte deviendrait un rejet non gere — qui arrete
    // Node. Pendant une coupure, les emissions attendent la reconnexion.
    const opts = { enableOfflineQueue: true, maxRetriesPerRequest: null };
    const pub = redis.duplicate(opts);
    const sub = redis.duplicate(opts);
    pub.on('error', () => undefined); // journalise par le client principal
    sub.on('error', () => undefined);
    this.clients.push(pub, sub);
    this.adapter = createAdapter(pub, sub, {
      // ioredis prefixe les CLES, pas les canaux : on le fait a la main.
      key: `${redis.options.keyPrefix ?? ''}socket.io`,
    });
  }

  /** Appele par Nest a `app.close()` : libere aussi les deux connexions. */
  async close(server: Server): Promise<void> {
    await super.close(server);
    await Promise.all(this.clients.map((c) => c.quit().catch(() => undefined)));
  }

  createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, options) as Server;
    if (this.adapter) server.adapter(this.adapter);
    return server;
  }
}
