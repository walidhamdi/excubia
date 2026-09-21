import { Global, Module } from '@nestjs/common';
import { DetectedDevicesRegistry } from './detected-devices.registry';

/**
 * Registre des boitiers non configures — GLOBAL, et pour une raison precise.
 *
 * Quatre chemins d'entree y ecrivent ou y lisent : l'enrolement HTTP
 * (MachinesModule), le heartbeat MQTT (JetsonRegistryModule), la sonde reseau
 * et l'adoption (JetsonsModule). L'etat etant en MEMOIRE, il leur faut la
 * MEME instance : un provider declare dans chaque module donnerait quatre
 * registres distincts, et un boitier detecte par MQTT resterait invisible a
 * l'adoption.
 *
 * `@Global()` plutot qu'un import dans trois modules : c'est un singleton de
 * processus, exactement comme le client Prisma.
 */
@Global()
@Module({
  providers: [DetectedDevicesRegistry],
  exports: [DetectedDevicesRegistry],
})
export class DetectedDevicesModule {}
