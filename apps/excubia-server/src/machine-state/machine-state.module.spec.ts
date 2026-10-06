import { Test } from '@nestjs/testing';

import { LivenessRegistry } from '../common/liveness-registry';
import { PlannedStopsService } from '../escalation/planned-stops.service';
import { EventsGateway } from '../mqtt-gateway/events.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { MachineStateRecorderService } from './machine-state-recorder.service';
import { MachineStateRegistry } from './machine-state-registry';
import { ConfigService } from '@nestjs/config';
import { InvalidationBus } from '../redis/invalidation-bus';

/**
 * Le câblage de l'enregistreur résout-il, et se comporte-t-il quand la base ne
 * répond rien ?
 *
 * On déclare les fournisseurs directement plutôt que d'importer
 * `MachineStateModule`, et c'est délibéré : celui-ci importe
 * `EscalationModule`, dont `EscalationDeliveryService` dépend de `PushService`
 * fourni par un module `@Global`. Compiler ce graphe complet ferait de cette
 * spec un test de l'escalade, qui casserait pour des raisons sans rapport avec
 * ce qu'elle vérifie. `PlannedStopsService` est donc simulé.
 */
const spans: any[] = [];
const FAKE_PRISMA: any = {
  machineStateSpan: {
    findMany: async () => [],
    updateMany: async () => ({ count: 0 }),
    findFirst: async () => null,
    create: async ({ data }: any) => {
      spans.push(data);
      return data;
    },
  },
  machine: {
    findUnique: async ({ where }: any) =>
      where.id === 'connue' ? { companyId: 'c1', learningMode: 'ACTIVE', sleepMode: false } : null,
  },
  event: { groupBy: async () => [] },
};

/** Ce que la passerelle a diffusé, pour vérifier qu'un changement s'annonce. */
const emitted: any[] = [];

describe('MachineStateRecorderService', () => {
  let recorder: MachineStateRecorderService;

  beforeEach(async () => {
    spans.length = 0;
    emitted.length = 0;
    const moduleRef = await Test.createTestingModule({
      providers: [
        MachineStateRegistry,
        MachineStateRecorderService,
        { provide: PrismaService, useValue: FAKE_PRISMA },
        { provide: PlannedStopsService, useValue: { findActivePlannedStop: async () => null } },
        // Registre réel : classe pure, en mémoire, aucune dépendance. Le
        // simuler cacherait justement le repli de cadence qu'on veut exercer.
        LivenessRegistry,
        {
          provide: EventsGateway,
          useValue: {
            emitMachineState: (companyId: string, payload: any) =>
              emitted.push({ companyId, ...payload }),
          },
        },
        // Bus local (sans Redis) et processus qui INGERE : le cas d'une
        // instance unique, celui que ces tests decrivent.
        { provide: InvalidationBus, useValue: new InvalidationBus(null) },
        {
          provide: ConfigService,
          useValue: new ConfigService({ ingestion: { enabled: true } }),
        },
      ],
    }).compile();
    recorder = moduleRef.get(MachineStateRecorderService);
  });

  it('se construit', () => {
    expect(recorder).toBeDefined();
  });

  it('annonce le changement de catégorie sur le socket', async () => {
    await recorder.recordSensorFrame('connue', 'RUNNING', { planned: false, faulted: false }, 'mqtt');
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({ companyId: 'c1', machineId: 'connue', category: 'RUNNING' });
    expect(emitted[0].previousCategory).toBeNull();
    expect(typeof emitted[0].startedAt).toBe('string');
  });

  it('une diffusion qui échoue ne fait pas perdre la période', async () => {
    const boom = recorder as any;
    boom.wsGateway = { emitMachineState: () => { throw new Error('socket mort'); } };
    await expect(
      recorder.recordSensorFrame('connue', 'RUNNING', { planned: false, faulted: false }, 'mqtt'),
    ).resolves.toBeUndefined();
    expect(spans).toHaveLength(1);
  });

  it('écrit une période pour une machine connue', async () => {
    await recorder.record('connue', 'SENSOR', { status: 'RUNNING' }, 'mqtt');
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({
      machineId: 'connue',
      companyId: 'c1',
      category: 'RUNNING',
      openedBy: 'mqtt',
    });
  });

  it('n’écrit rien pour une machine inconnue, et ne lève pas', async () => {
    // L'appelant MQTT fait `void` : une promesse rejetée ferait tomber Node.
    await expect(
      recorder.record('inconnue', 'SENSOR', { status: 'RUNNING' }, 'mqtt'),
    ).resolves.toBeUndefined();
    expect(spans).toHaveLength(0);
  });

  it('une perte de télémétrie s’écrit en TELEMETRY_LOSS, pas en arrêt', async () => {
    await recorder.record('connue', 'LIVENESS', { active: true }, 'liveness');
    expect(spans[0].category).toBe('TELEMETRY_LOSS');
    expect(spans[0].category).not.toBe('IDLE');
  });

  it('une trame capteur pose statut, calendrier et panne en une seule période', async () => {
    await recorder.recordSensorFrame('connue', 'RUNNING', { planned: false, faulted: true }, 'mqtt');
    // Le drapeau de panne prime sur le statut capteur : une seule période, ERROR.
    expect(spans).toHaveLength(1);
    expect(spans[0].category).toBe('ERROR');
  });

  it('le démarrage sans période ouverte ne fait rien', async () => {
    await expect(recorder.onModuleInit()).resolves.toBeUndefined();
  });
});
