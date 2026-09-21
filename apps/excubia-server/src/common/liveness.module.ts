import { Global, Module } from '@nestjs/common';
import { LivenessRegistry } from './liveness-registry';

/**
 * Registre de vivacite — GLOBAL, comme le client Prisma.
 *
 * Trois modules le lisent ou l'ecrivent : `mqtt-gateway` (les trames le
 * nourrissent, le cron le balaye), `jetsons` (la presence affichee dans la
 * Flotte en derive) et `machines` (l'etat OFF et le heartbeat vu depuis une
 * machine). L'etat etant en MEMOIRE, il leur faut la MEME instance — un
 * provider declare dans chaque module donnerait trois registres, et les vues
 * se remettraient a se contredire, ce que ce lot corrige.
 */
@Global()
@Module({
  providers: [LivenessRegistry],
  exports: [LivenessRegistry],
})
export class LivenessModule {}
