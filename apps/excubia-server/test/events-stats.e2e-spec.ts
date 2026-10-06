/**
 * `GET /events/machine/:id/sensor/:type/stats` — agregat EN BASE.
 *
 * OPT-IN : DATABASE_URL_TEST doit pointer une base JETABLE.
 */
import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { LoginAttemptRegistry } from '../src/auth/login-attempt.registry';
import { systemRoleId } from './role-fixtures';

const URL = process.env.DATABASE_URL_TEST;
const d = URL ? describe : describe.skip;
const PWD = 'MotDePasse-2026';

d('Statistiques capteur (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;
  const tok = { a: '', b: '' };
  let machine = '';

  const stats = (token: string, qs = '') =>
    http
      .get(`/events/machine/${machine}/sensor/CURRENT/stats${qs}`)
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: URL },
      stdio: 'ignore',
    });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "Event","Machine","RefreshToken","AuthAuditLog","User","Company" ' +
        'RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());

    const mkCompany = async (slug: string) =>
      (await prisma.company.create({ data: { name: slug, slug: `${slug}-${Date.now()}` } })).id;
    const coA = await mkCompany('stats-a');
    const coB = await mkCompany('stats-b');
    for (const [email, companyId] of [['a@stats.local', coA], ['b@stats.local', coB]]) {
      await prisma.user.create({
        data: {
          name: email, email, password: await bcrypt.hash(PWD, 12),
          role: 'CLIENT_ADMIN', companyId, roleId: await systemRoleId(prisma, companyId, 'client_admin'),
        },
      });
    }
    machine = (
      await prisma.machine.create({
        data: { name: 'Presse stats', type: 'CUT', brand: 'KOMAX', zone: '', companyId: coA },
      })
    ).id;

    const now = Date.now();
    const mk = (state: string, minutesAgo: number, sensorType = 'CURRENT') => ({
      machineId: machine, sensorType: sensorType as never, state,
      data: { rms: 1 }, createdAt: new Date(now - minutesAgo * 60_000),
    });
    await prisma.event.createMany({
      data: [
        mk('RUNNING', 1), mk('RUNNING', 2), mk('RUNNING', 3),
        mk('OVERCURRENT', 4),
        mk('STANDBY', 5), mk('STANDBY', 6),
        mk('RUNNING', 60 * 30), // hors de la fenetre de 24 h
        mk('GREEN', 1, 'TOWER'), // autre capteur
      ],
    });

    const login = async (email: string) =>
      (await http.post('/auth/login').send({ email, password: PWD }).expect(201)).body.accessToken;
    tok.a = await login('a@stats.local');
    tok.b = await login('b@stats.local');
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });
  beforeEach(async () => {
    await app.get(LoginAttemptRegistry).reset();
  });

  it('compte par etat, dans la fenetre et pour ce capteur seulement', async () => {
    const res = await stats(tok.a);
    expect(res.body).toEqual({
      total: 6,
      period: '24h',
      states: { RUNNING: 3, OVERCURRENT: 1, STANDBY: 2 },
    });
  });

  it('les lignes brutes seulement sur demande, du plus ancien au plus recent', async () => {
    const res = await stats(tok.a, '?includeEvents=true');
    expect(res.body.events).toHaveLength(6);
    const times = res.body.events.map((e: { createdAt: string }) => Date.parse(e.createdAt));
    expect([...times].sort((x, y) => x - y)).toEqual(times);
  });

  it('une AUTRE societe ne compte rien de cette machine', async () => {
    const res = await stats(tok.b);
    expect(res.body.total).toBe(0);
    expect(res.body.states).toEqual({});
  });
});
