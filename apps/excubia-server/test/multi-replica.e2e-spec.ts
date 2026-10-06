/**
 * DEUX replicas dans un meme processus de test, qui ne partagent QUE Redis et
 * la base — comme deux conteneurs derriere un repartiteur.
 *
 *   A : INGESTION_ENABLED=true  (abonne MQTT, etat en memoire)
 *   B : INGESTION_ENABLED=false (API, sockets, travaux)
 *
 * Chaque test ecrit d'un cote et lit de l'autre : c'est la seule facon de
 * prouver qu'un etat est PARTAGE plutot que seulement coherent en local.
 *
 * OPT-IN : DATABASE_URL_TEST, REDIS_URL_TEST et QUEUE_REDIS_URL_TEST, trois
 * instances JETABLES.
 */
import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { LivenessRegistry } from '../src/common/liveness-registry';
import { DetectedDevicesRegistry } from '../src/jetsons/detected-devices.registry';
import { MachineStateRecorderService } from '../src/machine-state/machine-state-recorder.service';
import { MqttGatewayService } from '../src/mqtt-gateway/mqtt-gateway.service';
import { RedisIoAdapter } from '../src/redis/redis-io.adapter';
import { REDIS_CLIENT, type RedisClient } from '../src/redis/redis.tokens';
import { systemRoleId } from './role-fixtures';

const DB = process.env.DATABASE_URL_TEST;
const REDIS = process.env.REDIS_URL_TEST;
const QUEUE = process.env.QUEUE_REDIS_URL_TEST;
const d = DB && REDIS && QUEUE ? describe : describe.skip;

const until = async (cond: () => boolean | Promise<boolean>, timeoutMs = 15_000) => {
  const end = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('delai depasse');
    await new Promise((r) => setTimeout(r, 50));
  }
};

d('Plusieurs replicas (e2e)', () => {
  jest.setTimeout(60_000);

  let prisma: PrismaClient;
  let a: INestApplication; // ingere
  let b: INestApplication; // API seulement
  let token = '';
  let companyId = '';

  /** Un replica, avec ses variables d'environnement propres. */
  const boot = async (ingests: boolean) => {
    process.env.INGESTION_ENABLED = String(ingests);
    const { AppModule } = require('../src/app.module');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = mod.createNestApplication();
    await app.init();
    return app;
  };

  beforeAll(async () => {
    const run = Date.now();
    process.env.DATABASE_URL = DB;
    process.env.REDIS_URL = REDIS;
    process.env.REDIS_KEY_PREFIX = `mr${run}:`;
    process.env.QUEUE_REDIS_URL = QUEUE;
    process.env.QUEUE_PREFIX = `mr${run}`;
    process.env.MQTT_BROKER_URL = 'mqtt://127.0.0.1:1';
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: DB },
      stdio: 'ignore',
    });
    prisma = new PrismaClient({ datasources: { db: { url: DB } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "Machine","RefreshToken","AuthAuditLog","User","Company" RESTART IDENTITY CASCADE',
    );

    a = await boot(true);
    b = await boot(false);

    const company = await prisma.company.create({
      data: { name: 'Usine replicas', slug: `rep-${run}` },
    });
    companyId = company.id;
    const roleId = await systemRoleId(prisma, companyId, 'client_admin');
    await prisma.user.create({
      data: {
        name: 'admin', email: 'admin-rep@t.local',
        password: await bcrypt.hash('MotDePasse-2026', 12),
        role: 'CLIENT_ADMIN', companyId, roleId,
      },
    });
    token = (
      await request(b.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin-rep@t.local', password: 'MotDePasse-2026' })
        .expect(201)
    ).body.accessToken;
  }, 180_000);

  afterAll(async () => {
    await a?.close();
    await b?.close();
    await prisma?.$disconnect();
    delete process.env.INGESTION_ENABLED;
  });

  it('seul A s abonne a MQTT', () => {
    const client = (m: INestApplication) =>
      (m.get(MqttGatewayService) as unknown as { client?: unknown }).client;
    expect(client(a)).toBeDefined();
    expect(client(b)).toBeUndefined();
  });

  it('une machine supprimee via B est oubliee par l enregistreur de A', async () => {
    const machine = await prisma.machine.create({
      data: { name: 'A supprimer', type: 'CUT', brand: 'KOMAX', zone: '', companyId },
    });
    const invalidate = jest.spyOn(a.get(MachineStateRecorderService), 'invalidate');
    await request(b.getHttpServer())
      .delete(`/machines/${machine.id}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    await until(() => invalidate.mock.calls.some(([id]) => id === machine.id));
    invalidate.mockRestore();
  });

  it('B sert le seuil de presence APPRIS par A', async () => {
    const la = a.get(LivenessRegistry);
    const lb = b.get(LivenessRegistry);
    // A voit des trames toutes les 2 s : il apprend un seuil court.
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) la.touch('jts-rep', null, t0 + i * 2_000);
    const learned = la.thresholdFor('jts-rep');
    expect(learned).toBeLessThan(lb.thresholdFor('jamais-vu'));
    // B ne voit aucune trame ; il relit ce que A publie.
    await until(() => lb.thresholdFor('jts-rep') === learned);
  });

  it('un boitier detecte par A est liste par B', async () => {
    await a.get(DetectedDevicesRegistry).remember('JTS-REP-NEUF', { ip: '10.0.0.7' });
    const listed = await b.get(DetectedDevicesRegistry).list();
    expect(listed.map((x) => x.matricule)).toContain('JTS-REP-NEUF');
    await b.get(DetectedDevicesRegistry).forget('JTS-REP-NEUF');
    expect(await a.get(DetectedDevicesRegistry).get('JTS-REP-NEUF')).toBeNull();
  });

  it('socket.io : un evenement emis par A atteint le serveur de B', async () => {
    // Deux serveurs socket.io montes comme en production (RedisIoAdapter).
    // `serverSideEmit` passe par le meme canal Redis que `to(room).emit`.
    const adapterA = new RedisIoAdapter(a, a.get<RedisClient>(REDIS_CLIENT));
    const adapterB = new RedisIoAdapter(b, b.get<RedisClient>(REDIS_CLIENT));
    const ioA = adapterA.createIOServer(0);
    const ioB = adapterB.createIOServer(0);
    try {
      const received: unknown[] = [];
      ioB.on('replica:ping', (payload: unknown) => received.push(payload));
      // Laisse les abonnements Redis s'etablir.
      await new Promise((r) => setTimeout(r, 300));
      ioA.serverSideEmit('replica:ping', { from: 'A' });
      await until(() => received.length === 1);
      expect(received[0]).toEqual({ from: 'A' });
    } finally {
      await adapterA.close(ioA);
      await adapterB.close(ioB);
    }
  });
});
