/**
 * Cache de resolution de l'ingestion MQTT — branche dans la vraie application.
 *
 * Le spec unitaire prouve le cache ; celui-ci prouve le CABLAGE : que les
 * ecritures faites par l'API (lier, endormir, delier un boitier) vident bien la
 * table que lit l'ingestion. Un crochet oublie ne se verrait nulle part
 * ailleurs — la trame suivante serait simplement traitee avec l'etat d'avant.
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
import { JetsonRegistryService } from '../src/jetsons/jetson-registry.service';
import { MqttGatewayService } from '../src/mqtt-gateway/mqtt-gateway.service';
import { EventsGateway } from '../src/mqtt-gateway/events.gateway';
import { MachineStateRecorderService } from '../src/machine-state/machine-state-recorder.service';
import { systemRoleId } from './role-fixtures';

const URL = process.env.DATABASE_URL_TEST;
const d = URL ? describe : describe.skip;
const PWD = 'MotDePasse-2026';
const MATRICULE = 'JTS-E2E-CACHE';

d('Cache de resolution MQTT (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;
  let lookups: jest.SpyInstance;
  let token = '';
  const ids = { company: '', machine: '', jetson: '' };

  const auth = () => ({ Authorization: `Bearer ${token}` });
  /** Une trame capteur, par le meme chemin que le broker. 1,2 A = RUNNING. */
  // `handleMessage` est prive : c'est le point d'entree du broker, qu'on
  // appelle directement plutot que de monter un broker pour le test.
  type Ingest = { handleMessage(topic: string, data: unknown): Promise<void> };
  const frame = (rms = 1.2) =>
    (app.get(MqttGatewayService) as unknown as Ingest).handleMessage(
      `excubia/machines/${MATRICULE}/current`,
      { rms },
    );
  /** Ce que la derniere lecture en base a rendu pour le boitier. */
  const lastLoaded = async () =>
    (await lookups.mock.results.at(-1)!.value) as {
      machine: { sleepMode: boolean } | null;
    };
  const events = () =>
    prisma.event.count({ where: { machineId: ids.machine } });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: URL },
      stdio: 'ignore',
    });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "Event","Jetson","Machine","RefreshToken","AuthAuditLog","User","Company" ' +
        'RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());

    const company = await prisma.company.create({
      data: { name: 'Usine Cache', slug: `cache-${Date.now()}` },
    });
    ids.company = company.id;
    const roleId = await systemRoleId(prisma, company.id, 'client_admin');
    await prisma.user.create({
      data: {
        name: 'admin',
        email: 'admin-cache@t.local',
        password: await bcrypt.hash(PWD, 12),
        role: 'CLIENT_ADMIN',
        companyId: company.id,
        roleId,
      },
    });
    ids.machine = (
      await prisma.machine.create({
        data: {
          name: 'Presse cache',
          type: 'CUT',
          brand: 'KOMAX',
          zone: '',
          companyId: company.id,
        },
      })
    ).id;
    // Boitier alloue a la societe mais PAS encore lie a la machine.
    ids.jetson = (
      await prisma.jetson.create({
        data: { matricule: MATRICULE, companyId: company.id },
      })
    ).id;

    token = (
      await http
        .post('/auth/login')
        .send({ email: 'admin-cache@t.local', password: PWD })
        .expect(201)
    ).body.accessToken;
    lookups = jest.spyOn(app.get(JetsonRegistryService), 'findByMatricule');
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });
  beforeEach(async () => {
    await app.get(LoginAttemptRegistry).reset();
  });

  it('les trames repetees d un boitier non lie ne relisent pas la base', async () => {
    await frame();
    await frame();
    await frame();
    expect(lookups).toHaveBeenCalledTimes(1);
    expect(await events()).toBe(0);
  });

  it('LIER le boitier : la trame suivante atteint la machine', async () => {
    await http
      .post(`/jetsons/${ids.jetson}/bind`)
      .set(auth())
      .send({ machineId: ids.machine })
      .expect(201);

    await frame();
    expect(lookups).toHaveBeenCalledTimes(2);
    expect(await events()).toBe(1);

    await frame(); // et de nouveau depuis le cache
    expect(lookups).toHaveBeenCalledTimes(2);
    expect(await events()).toBe(2);
  });

  it('statut inchange : aucun machine:update ; changement : un seul, machine entiere', async () => {
    const pushes = jest.spyOn(app.get(EventsGateway), 'emitMachineUpdate');
    try {
      await frame(); // RUNNING, deja RUNNING depuis les trames precedentes
      await frame();
      expect(pushes).not.toHaveBeenCalled();

      await frame(0.5); // STANDBY : le statut change
      expect(pushes).toHaveBeenCalledTimes(1);
      const pushed = pushes.mock.calls[0][1] as any;
      const stored = await prisma.machine.findUnique({
        where: { id: ids.machine },
      });
      expect(pushed.status).toBe(stored!.status);
      expect(pushed.status).not.toBe('RUNNING');
      // La projection COMPLETE, presence du boitier comprise : l'Angular
      // remplace l'objet, et lit un `online` absent comme « hors ligne ».
      expect(pushed.jetson.id).toBe(ids.jetson);
      expect(typeof pushed.jetson.online).toBe('boolean');
      expect('assignedZone' in pushed).toBe(true);
      expect('technicians' in pushed).toBe(true);

      await frame(0.5); // meme statut : silence
      expect(pushes).toHaveBeenCalledTimes(1);
    } finally {
      pushes.mockRestore();
    }
  });

  it('ENDORMIR la machine : la trame suivante la voit endormie', async () => {
    const pushes = jest.spyOn(app.get(EventsGateway), 'emitMachineUpdate');
    await http
      .post(`/machines/${ids.machine}/sleep`)
      .set(auth())
      .send({ sleep: true, durationMinutes: 30 })
      .expect(201);
    // L'ecriture HTTP diffuse elle-meme : les autres ecrans n'attendent plus
    // une trame pour voir la machine endormie.
    expect(pushes).toHaveBeenCalledWith(
      ids.company,
      expect.objectContaining({ id: ids.machine, sleepMode: true }),
    );
    pushes.mockRestore();

    await frame();
    expect(lookups).toHaveBeenCalledTimes(3);
    expect((await lastLoaded()).machine!.sleepMode).toBe(true);
  });

  it('DELIER le boitier : ses trames cessent d atteindre la machine', async () => {
    await http.post(`/jetsons/${ids.jetson}/unbind`).set(auth()).expect(201);
    const before = await events();

    await frame();
    expect(lookups).toHaveBeenCalledTimes(4);
    expect((await lastLoaded()).machine).toBeNull();
    expect(await events()).toBe(before);
  });
  it('SUPPRIMER une machine vide aussi la memoire de l enregistreur d etats', async () => {
    // Machine SANS historique : l'API refuse (a raison) de supprimer une
    // machine qui a des releves.
    const fresh = await prisma.machine.create({
      data: { name: 'Machine a supprimer', type: 'CUT', brand: 'KOMAX', zone: '', companyId: ids.company },
    });
    const invalidate = jest.spyOn(app.get(MachineStateRecorderService), 'invalidate');
    await http.delete(`/machines/${fresh.id}`).set(auth()).expect(200);
    expect(invalidate).toHaveBeenCalledWith(fresh.id);
    invalidate.mockRestore();
  });
});
