/**
 * LE SCENARIO COMPLET, de la panne a l'etiquette d'apprentissage.
 *
 * panne capteur → Event → RepairOrder → escalade N1 → N2 → prise en charge
 * mobile → l'escalade s'arrete → resolution mobile → etiquette enregistree
 *
 * POURQUOI CE FICHIER EXISTE. Chaque maillon de cette chaine a son propre test
 * ailleurs, et tous passaient pendant que la chaine, elle, etait rompue : le
 * moteur montait les niveaux sans que le telephone sonne, et la prise en charge
 * n'ecrivait aucun accuse. Un test par maillon ne dit rien de la chaine.
 *
 * Celui-ci ne teste aucun composant. Il verifie qu'une panne finit en donnee
 * d'apprentissage — la seule chose que ce produit doit savoir faire.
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
import { EscalationService } from '../src/escalation/escalation.service';
import { EscalationCronService } from '../src/escalation/escalation-cron.service';
import { PushService } from '../src/validation/push.service';
import { systemRoleId } from './role-fixtures';

const URL = process.env.DATABASE_URL_TEST;
const d = URL ? describe : describe.skip;
const PWD = 'MotDePasse-2026';

d('Le parcours du terrain, de bout en bout (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;
  let escalation: EscalationService;
  let cron: EscalationCronService;
  let pushSpy: jest.SpyInstance;

  const ids = { co: '', couverte: '', orpheline: '', karim: '', sofiane: '', admin: '' };
  const tok = { admin: '', karim: '', sofiane: '' };
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: URL }, stdio: 'ignore' });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "EscalationNotification","EscalationLevelUser","EscalationLevel","EscalationRule",' +
        '"ValidationTarget","ValidationRequest","RepairOrder","Event","MachineTechnician","Machine",' +
        '"KnowledgeBase","RefreshToken","AuthAuditLog","User","AccessRole","Company" RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());
    escalation = app.get(EscalationService);
    cron = app.get(EscalationCronService);
    // Aucun appareil n'est enregistre en test : on observe l'INTENTION d'envoi,
    // qui est ce qui distingue une escalade partie d'une ligne en base.
    pushSpy = jest.spyOn(app.get(PushService), 'send');

    const co = await prisma.company.create({ data: { name: 'Usine Nord', slug: `n-${Date.now()}` } });
    ids.co = co.id;
    const mkUser = async (name: string, email: string, slug: string, legacy: any) =>
      (await prisma.user.create({
        data: {
          name, email, password: await bcrypt.hash(PWD, 12),
          role: legacy, companyId: co.id, roleId: await systemRoleId(prisma, co.id, slug),
        },
      })).id;
    ids.admin = await mkUser('Direction', 'admin@n.local', 'client_admin', 'CLIENT_ADMIN');
    ids.karim = await mkUser('Karim', 'karim@n.local', 'technician', 'TECHNICIAN');
    ids.sofiane = await mkUser('Sofiane', 'sofiane@n.local', 'technician', 'TECHNICIAN');

    const mk = async (name: string) =>
      (await prisma.machine.create({
        data: { name, type: 'CUT', brand: 'KOMAX', zone: 'Zone N', companyId: co.id },
      })).id;
    ids.couverte = await mk('MA-NORD-01');
    ids.orpheline = await mk('MA-NORD-99');

    // L'echelle : Karim tout de suite, Sofiane et la direction s'il n'a pas
    // repondu au bout de 15 minutes. Le delai d'un niveau est l'attente APRES
    // son alerte.
    await prisma.escalationRule.create({
      data: {
        name: 'Politique MA-NORD-01', companyId: co.id, isActive: true, machineId: ids.couverte,
        levels: {
          create: [
            { name: 'N1', level: 1, delayMinutes: 15, channels: ['push'], users: { create: [{ userId: ids.karim }] } },
            {
              name: 'N2', level: 2, delayMinutes: 15, channels: ['push'],
              users: { create: [{ userId: ids.sofiane }, { userId: ids.admin }] },
            },
          ],
        },
      },
    });

    const login = async (e: string) =>
      (await http.post('/auth/login').send({ email: e, password: PWD }).expect(201)).body.accessToken;
    tok.admin = await login('admin@n.local');
    tok.karim = await login('karim@n.local');
    tok.sofiane = await login('sofiane@n.local');
  }, 180_000);

  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });
  beforeEach(async () => { await app.get(LoginAttemptRegistry).reset(); pushSpy.mockClear(); });

  /**
   * Reculer l'ouverture de `minutes`. L'echeance du niveau 1 (15 min apres
   * son alerte, partie a l'ouverture) recule d'autant : le cron lit
   * `escalationNextAt`, pas une horloge injectable.
   */
  const vieillir = (id: string, minutes: number) => {
    const opened = Date.now() - minutes * 60_000;
    return prisma.repairOrder.update({
      where: { id },
      data: { createdAt: new Date(opened), escalationNextAt: new Date(opened + 15 * 60_000) },
    });
  };

  // =========================================================================
  describe('1 · une machine sans politique ne peut plus ouvrir d\'ordre', () => {
    it('refuse, en nommant la machine et l\'endroit ou corriger', async () => {
      const avant = await prisma.repairOrder.count();
      const res = await http.post('/tickets').set(auth(tok.admin))
        .send({ machineId: ids.orpheline, priority: 'CRITICAL', description: 'Surchauffe' })
        .expect(400);

      // Le message doit suffire a agir sans ouvrir les journaux.
      expect(res.body.message).toContain('MA-NORD-99');
      expect(res.body.message).toContain('Escalade');
      expect(await prisma.repairOrder.count()).toBe(avant);
    });

    it('ne detruit rien : la machine et sa telemetrie restent intactes', async () => {
      expect(await prisma.machine.findUnique({ where: { id: ids.orpheline } })).not.toBeNull();
    });
  });

  // =========================================================================
  describe('2 · panne → ordre → escalade N1', () => {
    let ordre = '';

    it('l\'Event precede l\'ordre et lui survit', async () => {
      const ev = await prisma.event.create({
        data: {
          machineId: ids.couverte, sensorType: 'CURRENT', state: 'OVERCURRENT', priority: 3,
          data: { value: 31.4, unit: 'A', threshold: 25 },
        },
      });
      const res = await http.post('/tickets').set(auth(tok.admin))
        .send({ machineId: ids.couverte, priority: 'CRITICAL', description: 'OVERCURRENT 31.4 A' })
        .expect(201);
      ordre = res.body.id;
      await prisma.repairOrder.update({ where: { id: ordre }, data: { eventId: ev.id } });

      // La demande de validation que `onEpisodeTransition` ouvrirait sur le
      // chemin MQTT. Reproduite ici parce que ce test cree l'evenement a la
      // main : c'est elle qui porte la FENETRE, et donc la seule chose qui
      // rendra l'etiquette exploitable.
      await prisma.validationRequest.create({
        data: {
          kind: 'FAULT_REAL', machineId: ids.couverte, companyId: ids.co, eventId: ev.id,
          metric: 'CURRENT', windowStart: new Date(), detectedEventType: 'OVERCURRENT',
          machineRegime: 'RUNNING', expiresAt: new Date(Date.now() + 72 * 3_600_000),
          targets: { create: [{ userId: ids.sofiane, reason: 'assigned' }] },
        },
      });
      expect(res.body.status).toBe('OPEN');
    });

    it('N1 est parti vers Karim, et lui seul, des la creation', async () => {
      // La creation manuelle demarre l'echelle comme le chemin MQTT : elle
      // attendait jusqu'ici le passage du cron.
      const traces = await prisma.escalationNotification.findMany({ where: { ticketId: ordre } });
      expect(traces.map((t) => t.userId)).toEqual([ids.karim]);
      expect(traces[0].kind).toBe('ALERT');
      expect(traces[0].responded).toBe(false);
    });

    it('N2 attend son heure : rien ne bouge avant 15 minutes', async () => {
      await vieillir(ordre, 14);
      await cron.checkPendingTickets();
      expect(await prisma.escalationNotification.count({ where: { ticketId: ordre, level: { level: 2 } } })).toBe(0);
    });

    it('a 15 minutes, N2 previent Sofiane ET la direction', async () => {
      await vieillir(ordre, 16);
      await cron.checkPendingTickets();

      const n2 = await prisma.escalationNotification.findMany({ where: { ticketId: ordre, level: { level: 2 } } });
      expect(n2.map(n => n.userId).sort()).toEqual([ids.admin, ids.sofiane].sort());

      // …et Karim est relance : « toujours sans reponse ».
      const rappel = await prisma.escalationNotification.findMany({ where: { ticketId: ordre, kind: 'REMINDER' } });
      expect(rappel.map(n => n.userId)).toEqual([ids.karim]);
    });

    // ---------------------------------------------------------------------
    describe('2bis · le CONTEXTE DE DETECTION suit le ticket', () => {
      it('GET /tickets/:id porte le contexte complet', async () => {
        const res = await http.get(`/tickets/${ordre}`).set(auth(tok.karim)).expect(200);
        const d = res.body.detection;
        expect(d).not.toBeNull();
        expect(d).not.toBeUndefined();
        expect(d.metric).toBe('CURRENT');
        expect(d.detectedEventType).toBe('OVERCURRENT');
        expect(d.windowStart).toBeTruthy();
        expect(d.machineRegime).toBe('RUNNING');
      });

      it('les SEUILS accompagnent le contexte', async () => {
        // Le technicien lisait « OVERCURRENT » sans savoir a partir de quelle
        // valeur. Juger une mesure sans son seuil, c'est juger de memoire.
        const res = await http.get(`/tickets/${ordre}`).set(auth(tok.karim)).expect(200);
        expect(res.body.detection.thresholds).toEqual({
          normalBelow: 5, alertAtOrAbove: 9, unit: 'A',
        });
      });

      it('la MESURE est disponible sur la metrique qui en porte une', async () => {
        const res = await http.get(`/tickets/${ordre}`).set(auth(tok.karim)).expect(200);
        expect(res.body.event?.data?.value).toBe(31.4);
      });

      it('POST /accept RENVOIE le contexte — c\'etait la cause du bug', async () => {
        // `takeCharge` jetait cette reponse et rafraichissait depuis la LISTE,
        // dont les lignes n'ont pas de `detection` : le formulaire affichait
        // « contexte NON CHARGE » juste apres une prise en charge reussie.
        const res = await http.post(`/tickets/${ordre}/accept`).set(auth(tok.karim)).send({}).expect(201);
        expect(res.body.detection).toBeTruthy();
        expect(res.body.detection.metric).toBe('CURRENT');
        expect(res.body.detection.thresholds.alertAtOrAbove).toBe(9);
      });

      it('GET /tickets (LISTE) ne porte PAS le contexte — d\'ou le bug', async () => {
        // On l'epingle : c'est la difference qui a casse l'ecran, et la liste
        // n'a aucune raison de payer une jointure par ligne.
        const res = await http.get('/tickets').set(auth(tok.karim)).expect(200);
        const ligne = res.body.find((t: any) => t.id === ordre);
        expect(ligne).toBeTruthy();
        expect(ligne.detection).toBeUndefined();
      });
    });

    // ---------------------------------------------------------------------
    describe('3 · la prise en charge, depuis le mobile', () => {
      it('Karim accepte : un seul appel, et il repart IN_PROGRESS', async () => {
        const res = await http.post(`/tickets/${ordre}/accept`).set(auth(tok.karim)).send({}).expect(201);
        expect(res.body.status).toBe('IN_PROGRESS');
        expect(res.body.acceptedByUserId).toBe(ids.karim);
        expect(res.body.acceptedAt).not.toBeNull();
      });

      it('l\'accuse remonte a TOUS les niveaux, pas seulement au sien', async () => {
        // Quand quelqu'un s'en saisit, les niveaux inferieurs n'ont plus rien
        // a faire non plus. C'est la mesure qui repondra a « nos escalades
        // servent-elles a quelque chose ? ».
        const traces = await prisma.escalationNotification.findMany({ where: { ticketId: ordre } });
        expect(traces.every(t => t.responded)).toBe(true);
        expect(traces.every(t => t.respondedAt !== null)).toBe(true);
      });

      it('Sofiane arrive trop tard : refus NOMME, et rien n\'est ecrase', async () => {
        const res = await http.post(`/tickets/${ordre}/accept`).set(auth(tok.sofiane)).send({}).expect(409);
        expect(res.body.message).toContain('Karim');

        const o = await prisma.repairOrder.findUnique({ where: { id: ordre } });
        expect(o!.acceptedByUserId).toBe(ids.karim);
      });

      it('Karim qui reappuie ne casse rien — le reseau du terrain perd des reponses', async () => {
        const res = await http.post(`/tickets/${ordre}/accept`).set(auth(tok.karim)).send({}).expect(201);
        expect(res.body.acceptedByUserId).toBe(ids.karim);
      });

      it('l\'escalade S\'ARRETE : une heure plus tard, toujours aucun N3', async () => {
        await vieillir(ordre, 120);
        pushSpy.mockClear();
        await cron.checkPendingTickets();
        expect(pushSpy).not.toHaveBeenCalled();
        expect(await prisma.escalationNotification.count({ where: { ticketId: ordre, level: { level: 3 } } })).toBe(0);
      });
    });

    // ---------------------------------------------------------------------
    describe('4 · la resolution, et l\'etiquette qui en nait', () => {
      it('refuse une paternite declaree par le client', async () => {
        // `feedbackBy` n'est plus un champ du corps. Un client qui pretend
        // etiqueter au nom d'un autre est refuse, pas silencieusement ignore.
        await http.put(`/tickets/${ordre}/resolve`).set(auth(tok.karim))
          .send({ report: 'Roulement change', feedbackType: 'TRUE_POSITIVE', feedbackBy: ids.sofiane })
          .expect(400);
      });

      it('Karim clot : l\'etiquette est posee, et elle porte SON nom', async () => {
        await http.put(`/tickets/${ordre}/resolve`).set(auth(tok.karim))
          .send({
            decision: 'TRUE_FAULT',
            actionTaken: 'ReplacePart',
            faultType: 'BearingWear',
            component: 'MotorBearing',
            rootCause: 'Wear',
            comment: 'Roulement change',
          })
          .expect(200);

        const o = await prisma.repairOrder.findUnique({ where: { id: ordre } });
        expect(o!.status).toBe('RESOLVED');
        // QUI a repare — depuis le jeton, jamais depuis le corps.
        expect(o!.resolvedByUserId).toBe(ids.karim);
        expect(o!.feedbackBy).toBe(ids.karim);
        expect(o!.resolvedAt).not.toBeNull();
      });

      it('l\'etiquette d\'apprentissage est LA saisie du technicien, sans double emploi', async () => {
        const o = await prisma.repairOrder.findUnique({ where: { id: ordre } });
        expect(o!.feedbackType).toBe('TRUE_POSITIVE');
        // ECRITS EN COLONNES TYPEES, plus concatenes en texte libre.
        expect(o!.actionTaken).toBe('ReplacePart');
        expect(o!.feedbackSubcategory).toBe('MotorBearing');
        expect(o!.rootCause).toBe('Wear');
        expect(o!.report).toBe('Roulement change');
        expect(o!.feedbackAt).not.toBeNull();
      });

      it('L\'ETIQUETTE A REJOINT SA FENETRE — la ligne d\'apprentissage existe', async () => {
        const vr = await prisma.validationRequest.findFirst({ where: { repairOrderId: ordre } });
        expect(vr).not.toBeNull();
        expect(vr!.status).toBe('ANSWERED');
        expect(vr!.label).toBe('REAL_FAULT');
        // Inatteignable depuis le mobile avant ce lot : 0 ligne en production.
        expect(vr!.faultType).toBe('BearingWear');
        expect(vr!.answeredByUserId).toBe(ids.karim);
        // Le contexte fige, sans lequel l'etiquette ne vaut rien.
        expect(vr!.metric).toBe('CURRENT');
        expect(vr!.windowStart).not.toBeNull();
        // B · provenance   A · version du protocole de saisie
        expect(vr!.labelSource).toBe('intervention');
        expect(vr!.labelProtocolVersion).toBe('v2');
        expect(vr!.labelConflict).toBe(false);
      });

      it('l\'Event d\'origine est intact — la donnee brute n\'est jamais reecrite', async () => {
        const o = await prisma.repairOrder.findUnique({ where: { id: ordre }, include: { event: true } });
        expect((o!.event!.data as any).value).toBe(31.4);
        expect(o!.event!.state).toBe('OVERCURRENT');
      });

      it('la chaine complete est reconstituable depuis la seule ligne d\'ordre', async () => {
        const o = await prisma.repairOrder.findUnique({
          where: { id: ordre },
          include: { acceptedBy: true, resolvedBy: true, event: true, escalations: true },
        });
        expect(o!.acceptedBy!.name).toBe('Karim');
        expect(o!.resolvedBy!.name).toBe('Karim');
        expect(o!.event).not.toBeNull();
        expect(o!.escalations.length).toBeGreaterThanOrEqual(3); // N1 + les deux de N2
      });
    });
  });

  // =========================================================================
  describe('4bis · la branche FAUSSE ALERTE, de bout en bout', () => {
    let ordre2 = '';

    it('une seconde panne ouvre son ordre et sa fenetre', async () => {
      const ev = await prisma.event.create({
        data: {
          machineId: ids.couverte, sensorType: 'VIBRATION', state: 'ANOMALY', priority: 2,
          data: { anomaly_score: 0.91, unit: 'g' },
        },
      });
      const res = await http.post('/tickets').set(auth(tok.admin))
        .send({ machineId: ids.couverte, priority: 'HIGH', description: 'Vibration anormale' })
        .expect(201);
      ordre2 = res.body.id;
      await prisma.repairOrder.update({ where: { id: ordre2 }, data: { eventId: ev.id } });
      await prisma.validationRequest.create({
        data: {
          kind: 'FAULT_REAL', machineId: ids.couverte, companyId: ids.co, eventId: ev.id,
          metric: 'VIBRATION', windowStart: new Date(), detectedEventType: 'ANOMALY',
          machineRegime: 'RUNNING', expiresAt: new Date(Date.now() + 72 * 3_600_000),
        },
      });
      await http.post(`/tickets/${ordre2}/accept`).set(auth(tok.karim)).send({}).expect(201);
    });

    it('refuse une fausse alerte SANS raison — le champ est obligatoire', async () => {
      await http.put(`/tickets/${ordre2}/resolve`).set(auth(tok.karim))
        .send({ decision: 'FALSE_ALARM' })
        .expect(400);
    });

    it('refuse un faultType accompagnant une fausse alerte', async () => {
      await http.put(`/tickets/${ordre2}/resolve`).set(auth(tok.karim))
        .send({ decision: 'FALSE_ALARM', falseAlarmReason: 'SensorIssue', faultType: 'BearingWear' })
        .expect(400);
    });

    it('accepte la fausse alerte et la NUANCE est conservee', async () => {
      await http.put(`/tickets/${ordre2}/resolve`).set(auth(tok.karim))
        .send({ decision: 'FALSE_ALARM', falseAlarmReason: 'SensorIssue', comment: 'Capteur encrasse' })
        .expect(200);

      const o = await prisma.repairOrder.findUnique({ where: { id: ordre2 } });
      // La recomposition decision x raison : c'est ce qui rend la conversion
      // vers ValidationLabel possible SANS perdre la cause.
      expect(o!.feedbackType).toBe('FALSE_POSITIVE_SENSOR');
      // PLUS AUCUN `null` : la question ne se pose pas, et on le DIT.
      expect(o!.actionTaken).toBe('NotApplicable');
      expect(o!.feedbackSubcategory).toBe('NotApplicable');
      expect(o!.rootCause).toBe('NotApplicable');
      expect(o!.report).toBe('Capteur encrasse');

      const vr = await prisma.validationRequest.findFirst({ where: { repairOrderId: ordre2 } });
      expect(vr!.label).toBe('FALSE_ALARM');
      expect(vr!.faultType).toBe('NotApplicable');
      expect(vr!.metric).toBe('VIBRATION');
    });
  });

  // =========================================================================
  describe('5bis · la file v1 ne reclame que ce qu\'elle seule peut traiter', () => {
    let vrAvecOrdre = '';
    let vrSansOrdre = '';

    it('prepare deux demandes : une adossee a un ordre, une orpheline', async () => {
      // (a) evenement AVEC ordre de reparation → relevera de l'intervention v2
      const ev = await prisma.event.create({
        data: {
          machineId: ids.couverte, sensorType: 'TOWER', state: 'RED', priority: 3,
          data: { red: true, green: false, orange: false },
        },
      });
      const res = await http.post('/tickets').set(auth(tok.admin))
        .send({ machineId: ids.couverte, priority: 'HIGH', description: 'Colonne rouge' })
        .expect(201);
      await prisma.repairOrder.update({ where: { id: res.body.id }, data: { eventId: ev.id } });
      vrAvecOrdre = (await prisma.validationRequest.create({
        data: {
          kind: 'FAULT_REAL', machineId: ids.couverte, companyId: ids.co, eventId: ev.id,
          metric: 'TOWER', windowStart: new Date(),
          // `windowEnd` renseigne DELIBEREMENT. L'index partiel preexistant
          // `_open_episode_key` porte sur (machineId, metric) WHERE
          // windowEnd IS NULL AND status='PENDING' : le laisser nul monopolise
          // le creneau « episode ouvert » de cette machine et fait echouer les
          // tests suivants. Un episode CLOS dont personne n'a encore repondu
          // est de toute facon le cas realiste ici.
          windowEnd: new Date(),
          detectedEventType: 'RED',
          machineRegime: 'ERROR', expiresAt: new Date(Date.now() + 72 * 3_600_000),
          targets: { create: [{ userId: ids.karim, reason: 'assigned' }] },
        },
      })).id;

      // (b) demande SANS evenement → seule la file peut la traiter
      vrSansOrdre = (await prisma.validationRequest.create({
        data: {
          kind: 'STOP_REASON', machineId: ids.couverte, companyId: ids.co, eventId: null,
          metric: 'TOWER', windowStart: new Date(), windowEnd: new Date(),
          detectedEventType: 'RED', machineRegime: 'IDLE',
          expiresAt: new Date(Date.now() + 72 * 3_600_000),
          targets: { create: [{ userId: ids.karim, reason: 'assigned' }] },
        },
      })).id;
    });

    it('4 · la demande ADOSSEE A UN ORDRE est exclue de la file', async () => {
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.karim)).expect(200);
      expect(res.body.map((r: any) => r.id)).not.toContain(vrAvecOrdre);
    });

    it('5 · la demande SANS ordre reste dans la file', async () => {
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.karim)).expect(200);
      expect(res.body.map((r: any) => r.id)).toContain(vrSansOrdre);
    });

    it('elle est FILTREE, pas supprimee — la ligne existe et reste repondable', async () => {
      // Le filtre retire la SOLLICITATION, pas la donnee : le dashboard la voit
      // toujours, et l'API accepte encore une reponse.
      const ligne = await prisma.validationRequest.findUnique({ where: { id: vrAvecOrdre } });
      expect(ligne).not.toBeNull();
      expect(ligne!.status).toBe('PENDING');
    });

    it('6 · repondre par la file fonctionne toujours pour son cas legitime', async () => {
      await http.post(`/validation-requests/${vrSansOrdre}/answer`).set(auth(tok.karim))
        .send({ answer: 'BREAKDOWN' }).expect(201);
      const vr = await prisma.validationRequest.findUnique({ where: { id: vrSansOrdre } });
      expect(vr!.status).toBe('ANSWERED');
      expect(vr!.labelSource).toBe('queue');
      expect(vr!.labelProtocolVersion).toBe('v1');
    });

    it('3 · une demande repondue ne reste pas visible comme en attente', async () => {
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.karim)).expect(200);
      expect(res.body.map((r: any) => r.id)).not.toContain(vrSansOrdre);
    });
  });

  // =========================================================================
  describe('6 · integrite des etiquettes', () => {
    let ev3 = '';
    let vr3 = '';
    let ordre3 = '';

    it('A · une ligne ecrite sans protocole explicite est v1 par defaut', async () => {
      const ev = await prisma.event.create({
        data: {
          machineId: ids.couverte, sensorType: 'TOWER', state: 'RED', priority: 3,
          data: { red: true, green: false, orange: false },
        },
      });
      ev3 = ev.id;
      const vr = await prisma.validationRequest.create({
        data: {
          kind: 'FAULT_REAL', machineId: ids.couverte, companyId: ids.co, eventId: ev.id,
          metric: 'TOWER', windowStart: new Date(), detectedEventType: 'RED',
          machineRegime: 'ERROR', expiresAt: new Date(Date.now() + 72 * 3_600_000),
          targets: { create: [{ userId: ids.karim, reason: 'assigned' }] },
        },
      });
      vr3 = vr.id;
      // Le defaut est CORRECT PAR DEFINITION : une ligne qui n'a pas declare son
      // protocole a ete recueillie sous l'ancien.
      expect(vr.labelProtocolVersion).toBe('v1');
      expect(vr.labelSource).toBeNull();
      expect(vr.labelConflict).toBe(false);
    });

    it('D · un SECOND FAULT_REAL sur le meme event est refuse PAR LA BASE', async () => {
      await expect(
        prisma.validationRequest.create({
          data: {
            kind: 'FAULT_REAL', machineId: ids.couverte, companyId: ids.co, eventId: ev3,
            metric: 'TOWER', windowStart: new Date(), detectedEventType: 'RED',
            machineRegime: 'ERROR', expiresAt: new Date(Date.now() + 72 * 3_600_000),
          },
        }),
      ).rejects.toThrow();
    });

    it('D · mais un STOP_REASON sur le meme event reste autorise', async () => {
      // L'index ajoute par ce lot est PARTIEL : il ne vise que FAULT_REAL. Le
      // confondre avec un index total casserait le chemin des arrets.
      //
      // `windowEnd` renseigne DELIBEREMENT : l'index PREEXISTANT
      // `ValidationRequest_open_episode_key` porte sur (machineId, metric) SANS
      // discriminer le `kind`, et refuse donc deux episodes OUVERTS sur la meme
      // paire — quel que soit leur type. Contrainte anterieure a ce lot ; on la
      // contourne ici pour isoler ce qu'on veut prouver : le MEME eventId.
      const stop = await prisma.validationRequest.create({
        data: {
          kind: 'STOP_REASON', machineId: ids.couverte, companyId: ids.co, eventId: ev3,
          metric: 'TOWER', windowStart: new Date(), windowEnd: new Date(),
          detectedEventType: 'RED', machineRegime: 'IDLE',
          expiresAt: new Date(Date.now() + 72 * 3_600_000),
        },
      });
      expect(stop.id).toBeTruthy();
      expect(stop.eventId).toBe(ev3);
    });

    it('D · plusieurs lignes SANS eventId restent autorisees', async () => {
      const mk = () => prisma.validationRequest.create({
        data: {
          kind: 'FAULT_REAL', machineId: ids.couverte, companyId: ids.co, eventId: null,
          metric: 'VISION', windowStart: new Date(), windowEnd: new Date(),
          detectedEventType: 'ANOMALY', machineRegime: 'RUNNING',
          expiresAt: new Date(Date.now() + 72 * 3_600_000),
        },
      });
      expect((await mk()).id).toBeTruthy();
      expect((await mk()).id).toBeTruthy();
    });

    it('B · une reponse par la FILE porte source=queue et v1', async () => {
      await http.post(`/validation-requests/${vr3}/answer`).set(auth(tok.karim))
        .send({ label: 'FALSE_ALARM' }).expect(201);

      const vr = await prisma.validationRequest.findUnique({ where: { id: vr3 } });
      expect(vr!.label).toBe('FALSE_ALARM');
      expect(vr!.labelSource).toBe('queue');
      expect(vr!.labelProtocolVersion).toBe('v1');
    });

    it('C · la CONTRADICTION devient une donnee, pas une ligne de journal', async () => {
      const res = await http.post('/tickets').set(auth(tok.admin))
        .send({ machineId: ids.couverte, priority: 'HIGH', description: 'Colonne rouge' })
        .expect(201);
      ordre3 = res.body.id;
      await prisma.repairOrder.update({ where: { id: ordre3 }, data: { eventId: ev3 } });
      await http.post(`/tickets/${ordre3}/accept`).set(auth(tok.karim)).send({}).expect(201);

      // La file a dit FAUSSE ALERTE ; l'intervention dit VRAIE PANNE.
      await http.put(`/tickets/${ordre3}/resolve`).set(auth(tok.karim))
        .send({ decision: 'TRUE_FAULT', actionTaken: 'Repair', faultType: 'SensorFailure' }).expect(200);

      const vr = await prisma.validationRequest.findUnique({ where: { id: vr3 } });
      // La PREMIERE reponse fait foi — rien n'est ecrase.
      expect(vr!.label).toBe('FALSE_ALARM');
      expect(vr!.labelSource).toBe('queue');
      // Et la contradiction est REQUETABLE.
      expect(vr!.labelConflict).toBe(true);
      expect(vr!.conflictingFeedbackType).toBe('TRUE_POSITIVE');
    });

    it('C · une extraction peut ecarter les fenetres en conflit', async () => {
      const propres = await prisma.validationRequest.count({
        where: { status: 'ANSWERED', labelConflict: false, labelProtocolVersion: 'v2' },
      });
      const enConflit = await prisma.validationRequest.count({ where: { labelConflict: true } });
      expect(enConflit).toBe(1);
      // C'est LA requete que fera l'extraction : etiquettes structurees, non
      // contredites. Elle etait impossible avant ce lot.
      expect(propres).toBeGreaterThanOrEqual(1);
    });
  });

  // =========================================================================
  describe('5 · ce que la frontiere de societe interdit', () => {
    it('un technicien d\'une AUTRE usine ne peut pas prendre l\'ordre', async () => {
      const autre = await prisma.company.create({ data: { name: 'Usine Sud', slug: `s-${Date.now()}` } });
      const role = await systemRoleId(prisma, autre.id, 'technician');
      await prisma.user.create({
        data: {
          name: 'Etranger', email: 'etranger@s.local', password: await bcrypt.hash(PWD, 12),
          role: 'TECHNICIAN', companyId: autre.id, roleId: role,
        },
      });
      const t = (await http.post('/auth/login')
        .send({ email: 'etranger@s.local', password: PWD }).expect(201)).body.accessToken;

      const cible = await prisma.repairOrder.create({
        data: { machineId: ids.couverte, priority: 'HIGH', description: 'Autre panne', status: 'OPEN' },
      });

      // 404 et non 403 : confirmer l'existence d'un ordre etranger serait deja
      // une fuite. Il n'existe pas, de son point de vue.
      await http.post(`/tickets/${cible.id}/accept`).set(auth(t)).send({}).expect(404);

      const apres = await prisma.repairOrder.findUnique({ where: { id: cible.id } });
      expect(apres!.acceptedByUserId).toBeNull();
      expect(apres!.status).toBe('OPEN');
    });
  });
});
