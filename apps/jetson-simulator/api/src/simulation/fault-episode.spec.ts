/**
 * VERITE TERRAIN — cycle de vie d'un episode de panne injectee.
 *
 * POURQUOI CE FICHIER TESTE LE SERVICE ET NON LE RUNNER. `DeviceRunner` se
 * connecte a MQTT dans `start()` et n'a aucun harnais de simulacre — en batir
 * un serait un lot a part entiere. Ce qui compte ici n'est de toute facon pas la
 * boucle de publication : c'est que l'episode DEVIENNE UN FAIT DURABLE, et que
 * ce fait resiste au rearmement, au redemarrage et a l'arret.
 *
 * La base est un fichier SQLite JETABLE, cree et detruit par ce fichier. Le
 * SQLite du simulateur n'est jamais touche.
 */
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { SimulationService } from './simulation.service';
import type { FaultEpisodeEvent } from './device-runner';

const dir = mkdtempSync(join(tmpdir(), 'excubia-gt-'));
const FICHIER = join(dir, 'test.db');
const URL = `file:${FICHIER}`;

const ouverture = (o: Partial<Extract<FaultEpisodeEvent, { kind: 'opened' }>> = {}) => ({
  kind: 'opened' as const,
  episodeId: `ep-${Math.round(Math.random() * 1e9)}`,
  jetsonId: 'jetson-1',
  matricule: 'MAT-001',
  sensorId: 'capteur-current',
  sensorType: 'current',
  faultMode: 'target',
  startedAt: new Date('2026-08-07T10:00:00.000Z'),
  ...o,
});

describe('Verite terrain des pannes injectees', () => {
  let prisma: PrismaClient;
  let service: SimulationService;

  beforeAll(() => {
    execSync('npx prisma migrate deploy', {
      cwd: join(__dirname, '..', '..'),
      env: { ...process.env, DATABASE_URL: URL },
      stdio: 'ignore',
    });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    service = new SimulationService(prisma as never);
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => prisma.faultInjectionEpisode.deleteMany({}));

  // =========================================================================
  it('armer une panne cree EXACTEMENT un episode, encore ouvert', async () => {
    await service.recordFaultEpisode(ouverture({ episodeId: 'ep-1' }));

    const tous = await prisma.faultInjectionEpisode.findMany();
    expect(tous).toHaveLength(1);
    expect(tous[0]).toMatchObject({
      id: 'ep-1',
      jetsonId: 'jetson-1',
      matricule: 'MAT-001',
      sensorId: 'capteur-current',
      sensorType: 'current',
      faultMode: 'target',
      endedAt: null,
    });
    // Le debut est celui du PLAN, pas celui du tick qui l'a detecte.
    expect(tous[0].startedAt.toISOString()).toBe('2026-08-07T10:00:00.000Z');
  });

  it('la fin de la panne clot l\'episode', async () => {
    await service.recordFaultEpisode(ouverture({ episodeId: 'ep-2' }));
    const fin = new Date('2026-08-07T10:01:00.000Z');
    await service.recordFaultEpisode({ kind: 'closed', episodeId: 'ep-2', endedAt: fin });

    const ep = await prisma.faultInjectionEpisode.findUnique({ where: { id: 'ep-2' } });
    expect(ep!.endedAt!.toISOString()).toBe(fin.toISOString());
    // La fenetre est bornee : c'est ce qui la rend exploitable.
    expect(ep!.endedAt!.getTime() - ep!.startedAt.getTime()).toBe(60_000);
  });

  it('un REARMEMENT ne touche pas l\'episode precedent', async () => {
    // C'est LE defaut que ce lot corrige : jusqu'ici le plan etait un
    // emplacement unique, et rearmer effacait tout ce qu'on savait du precedent.
    await service.recordFaultEpisode(ouverture({ episodeId: 'ep-a', faultMode: 'target' }));
    await service.recordFaultEpisode({
      kind: 'closed', episodeId: 'ep-a', endedAt: new Date('2026-08-07T10:01:00.000Z'),
    });
    const avant = await prisma.faultInjectionEpisode.findUnique({ where: { id: 'ep-a' } });

    // Meme capteur, autre mode, plus tard.
    await service.recordFaultEpisode(ouverture({
      episodeId: 'ep-b', faultMode: 'drift', startedAt: new Date('2026-08-07T11:00:00.000Z'),
    }));

    const apres = await prisma.faultInjectionEpisode.findUnique({ where: { id: 'ep-a' } });
    expect(apres).toEqual(avant);
    expect(await prisma.faultInjectionEpisode.count()).toBe(2);
  });

  it('un episode CLOS est immuable — une seconde fermeture ne le reecrit pas', async () => {
    await service.recordFaultEpisode(ouverture({ episodeId: 'ep-c' }));
    const vraieFin = new Date('2026-08-07T10:01:00.000Z');
    await service.recordFaultEpisode({ kind: 'closed', episodeId: 'ep-c', endedAt: vraieFin });

    // Un `stop()` tardif, ou une carte memoire perdue puis retrouvee.
    await service.recordFaultEpisode({
      kind: 'closed', episodeId: 'ep-c', endedAt: new Date('2026-08-07T23:59:00.000Z'),
    });

    const ep = await prisma.faultInjectionEpisode.findUnique({ where: { id: 'ep-c' } });
    expect(ep!.endedAt!.toISOString()).toBe(vraieFin.toISOString());
  });

  it('fermer un episode inconnu ne leve pas', async () => {
    // La fermeture est best effort : elle peut arriver apres un redemarrage qui
    // a perdu la carte en memoire. Elle ne doit jamais interrompre le runner.
    await expect(
      service.recordFaultEpisode({ kind: 'closed', episodeId: 'jamais-vu', endedAt: new Date() }),
    ).resolves.toBeUndefined();
  });

  it('plusieurs capteurs d\'un meme boitier sont independants', async () => {
    await service.recordFaultEpisode(ouverture({ episodeId: 'c1', sensorId: 's-current', sensorType: 'current' }));
    await service.recordFaultEpisode(ouverture({ episodeId: 'v1', sensorId: 's-vib', sensorType: 'vibration', faultMode: 'spike' }));
    await service.recordFaultEpisode({ kind: 'closed', episodeId: 'c1', endedAt: new Date('2026-08-07T10:00:30.000Z') });

    const current = await prisma.faultInjectionEpisode.findUnique({ where: { id: 'c1' } });
    const vib = await prisma.faultInjectionEpisode.findUnique({ where: { id: 'v1' } });
    expect(current!.endedAt).not.toBeNull();
    expect(vib!.endedAt).toBeNull();          // celui-la court toujours
    expect(vib!.faultMode).toBe('spike');
  });

  it('plusieurs machines sont independantes', async () => {
    await service.recordFaultEpisode(ouverture({ episodeId: 'm1', jetsonId: 'j-1', matricule: 'MAT-001' }));
    await service.recordFaultEpisode(ouverture({ episodeId: 'm2', jetsonId: 'j-2', matricule: 'MAT-002' }));

    const parMachine = await prisma.faultInjectionEpisode.groupBy({
      by: ['matricule'], _count: true,
    });
    expect(parMachine).toHaveLength(2);
  });

  it('les quatre modes se persistent tels quels', async () => {
    for (const mode of ['target', 'drift', 'dropout', 'spike']) {
      await service.recordFaultEpisode(ouverture({ episodeId: `mode-${mode}`, faultMode: mode }));
    }
    const modes = (await prisma.faultInjectionEpisode.findMany({ orderBy: { faultMode: 'asc' } }))
      .map((e) => e.faultMode);
    expect(modes).toEqual(['drift', 'dropout', 'spike', 'target']);
  });

  it('un REDEMARRAGE ne perd rien — les episodes survivent au processus', async () => {
    await service.recordFaultEpisode(ouverture({ episodeId: 'survivant' }));
    await service.recordFaultEpisode({
      kind: 'closed', episodeId: 'survivant', endedAt: new Date('2026-08-07T10:02:00.000Z'),
    });

    // Nouveau client, nouveau service : le processus a redemarre.
    await prisma.$disconnect();
    const apresRedemarrage = new PrismaClient({ datasources: { db: { url: URL } } });
    try {
      const ep = await apresRedemarrage.faultInjectionEpisode.findUnique({ where: { id: 'survivant' } });
      expect(ep).not.toBeNull();
      expect(ep!.endedAt!.toISOString()).toBe('2026-08-07T10:02:00.000Z');
      expect(ep!.faultMode).toBe('target');
    } finally {
      await apresRedemarrage.$disconnect();
    }
    await prisma.$connect();
  });

  it('la RECONSTRUCTION est possible : machine → capteur → fenetre', async () => {
    // C'est la requete qui justifie tout le lot. Ses valeurs alimenteront
    // ensuite la recherche d'Events cote Excubia, sur `data.timestamp`.
    await service.recordFaultEpisode(ouverture({ episodeId: 'r1', startedAt: new Date('2026-08-07T10:00:00.000Z') }));
    await service.recordFaultEpisode({ kind: 'closed', episodeId: 'r1', endedAt: new Date('2026-08-07T10:00:56.000Z') });

    const closes = await prisma.faultInjectionEpisode.findMany({
      where: { endedAt: { not: null } },
      select: { matricule: true, sensorType: true, faultMode: true, startedAt: true, endedAt: true },
    });
    expect(closes).toEqual([{
      matricule: 'MAT-001',
      sensorType: 'current',
      faultMode: 'target',
      startedAt: new Date('2026-08-07T10:00:00.000Z'),
      endedAt: new Date('2026-08-07T10:00:56.000Z'),
    }]);
  });
});
