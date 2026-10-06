/**
 * Files BullMQ, de bout en bout : une trame en panne → travail `fault-opened`
 * → ordre de reparation → niveau 1 → travail `escalation-delivery` → push.
 *
 * OPT-IN, deux fois : DATABASE_URL_TEST (base JETABLE) ET QUEUE_REDIS_URL_TEST
 * (Redis de files JETABLE). Les autres suites tournent en mode EN LIGNE.
 */
import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { MqttGatewayService } from '../src/mqtt-gateway/mqtt-gateway.service';
import { PushService } from '../src/validation/push.service';
import { QueueService } from '../src/queue/queue.service';
import { systemRoleId } from './role-fixtures';

const URL = process.env.DATABASE_URL_TEST;
const QUEUE_URL = process.env.QUEUE_REDIS_URL_TEST;
const d = URL && QUEUE_URL ? describe : describe.skip;
const MATRICULE = 'JTS-E2E-QUEUE';

/** Attend une condition : les travaux s'executent de maniere asynchrone. */
const until = async (cond: () => Promise<boolean>, timeoutMs = 15_000) => {
  const end = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('delai depasse');
    await new Promise((r) => setTimeout(r, 50));
  }
};

d('Files BullMQ (e2e)', () => {
  // Travaux asynchrones, et un reessai a 2 s : au-dela du defaut de 5 s.
  jest.setTimeout(30_000);

  let app: INestApplication;
  let prisma: PrismaClient;
  let pushSpy: jest.SpyInstance;
  const ids = { company: '', machine: '', tech: '' };

  type Ingest = {
    handleMessage(topic: string, data: unknown): Promise<void>;
    createAutoTicket(...args: unknown[]): Promise<unknown>;
  };
  const gateway = () => app.get(MqttGatewayService) as unknown as Ingest;
  const frame = (rms: number) =>
    gateway().handleMessage(`excubia/machines/${MATRICULE}/current`, { rms });
  const orders = () => prisma.repairOrder.count({ where: { machineId: ids.machine } });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    process.env.QUEUE_REDIS_URL = QUEUE_URL;
    // Un prefixe par execution : aucun travail d'un passage precedent.
    process.env.QUEUE_PREFIX = `e2e${Date.now()}`;
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: URL },
      stdio: 'ignore',
    });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "EscalationRule","RepairOrder","Event","Jetson","Machine",' +
        '"RefreshToken","AuthAuditLog","User","Company" RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
    pushSpy = jest.spyOn(app.get(PushService), 'send');

    const company = await prisma.company.create({
      data: { name: 'Usine files', slug: `files-${Date.now()}` },
    });
    ids.company = company.id;
    const roleId = await systemRoleId(prisma, company.id, 'technician');
    ids.tech = (
      await prisma.user.create({
        data: {
          name: 'tech', email: 'tech-files@t.local',
          password: await bcrypt.hash('MotDePasse-2026', 12),
          role: 'TECHNICIAN', companyId: company.id, roleId,
        },
      })
    ).id;
    ids.machine = (
      await prisma.machine.create({
        data: {
          name: 'Presse files', type: 'CUT', brand: 'KOMAX', zone: '',
          companyId: company.id, learningMode: 'ACTIVE',
        },
      })
    ).id;
    await prisma.jetson.create({
      data: { matricule: MATRICULE, companyId: company.id, machineId: ids.machine },
    });
    // Politique par defaut : sans elle, aucun ordre n'est ouvert.
    await prisma.escalationRule.create({
      data: {
        name: 'defaut', companyId: company.id, isActive: true, isDefault: true,
        levels: {
          create: [{
            name: 'N1', level: 1, delayMinutes: 0, channels: ['push'],
            users: { create: [{ userId: ids.tech }] },
          }],
        },
      },
    });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  it('les files sont ACTIVES pour cette suite', () => {
    expect(app.get(QueueService).enabled).toBe(true);
  });

  it('une panne ouvre son ordre ET livre le niveau 1, par les files', async () => {
    await frame(1.2); // RUNNING : aucun episode
    pushSpy.mockClear();

    await frame(12); // OVERCURRENT : l'episode s'ouvre
    await until(async () => (await orders()) === 1);
    // Deux push partent : la question de validation, et le niveau 1. On
    // attend CELUI de l'escalade.
    const escalationPush = () =>
      pushSpy.mock.calls.filter(
        ([, message]) => (message as { data?: { escalationLevel?: number } }).data?.escalationLevel === 1,
      );
    await until(async () => escalationPush().length === 1);
    expect(escalationPush()[0][0]).toEqual([ids.tech]);
  });

  it('un echec PASSAGER est reessaye : l ordre finit par exister', async () => {
    // Fin du premier episode. Le rearmement dure 30 s (anti-rebond) : on
    // oublie la machine dans le registre plutot que d'attendre.
    await frame(1.2);
    const before = await orders();
    const registry = (app.get(MqttGatewayService) as unknown as {
      episodes: { forget(id: string): void };
    }).episodes;
    registry.forget(ids.machine);

    const spy = jest
      .spyOn(gateway(), 'createAutoTicket')
      .mockRejectedValueOnce(new Error('base indisponible (simulee)'));
    try {
      await frame(12);
      // Premiere tentative en echec, seconde ~2 s plus tard.
      await until(async () => (await orders()) === before + 1);
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      spy.mockRestore();
    }
  });
});
