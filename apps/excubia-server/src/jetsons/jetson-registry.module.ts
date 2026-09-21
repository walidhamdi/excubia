import { Module } from '@nestjs/common';
import { JetsonRegistryService } from './jetson-registry.service';

/**
 * Module minimal, isole exprès.
 *
 * Le gateway MQTT a besoin du registre pour resoudre l'emetteur d'une trame,
 * et la flotte a besoin du gateway pour annoncer une detection : les declarer
 * dans le meme module creerait un cycle MqttGatewayModule <-> JetsonsModule.
 * Extraire le registre — qui ne depend que de Prisma (global) — rompt le cycle
 * sans recourir a `forwardRef`, qui l'aurait masque plutot que resolu.
 */
@Module({
  providers: [JetsonRegistryService],
  exports: [JetsonRegistryService],
})
export class JetsonRegistryModule {}
