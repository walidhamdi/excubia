import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { withDerivedStatus } from '../jetsons/jetson-status';
import { DetectedDevicesRegistry } from '../jetsons/detected-devices.registry';
import { JetsonRegistryService } from '../jetsons/jetson-registry.service';
import { EventsGateway } from '../mqtt-gateway/events.gateway';

export interface EnrollDeviceDto {
  /** Identite portee par le boitier. Absente au tout premier demarrage. */
  matricule?: string;
  /** Libelle lisible remonte par l'appareil. */
  name?: string;
  jetsonIp?: string;
  sensors?: string[];
}

/**
 * Enrolement d'un BOITIER dans la flotte.
 *
 * Changement de nature depuis le lot flotte : l'enrolement ne cree plus de
 * machine. Un boitier qui se presente rejoint la flotte en `UNALLOCATED` ;
 * l'attribuer a une usine puis a une machine sont deux decisions d'admin,
 * distinctes et posterieures. C'est ce qui permet de deplacer un boitier
 * ensuite sans jamais le reflasher.
 *
 * Le secret est PLATEFORME : il authentifie l'appareil, pas son proprietaire.
 * Le JETON DE SOCIETE (`Company.enrollmentToken`) est, lui, optionnel : un
 * boitier configure avec ce jeton entre directement dans la flotte de cette
 * societe (enrolement automatique). Sans jeton, il reste detecte et recoit un
 * code d'appairage que l'admin de l'usine saisit pour le reclamer.
 *
 * Client BRUT : aucun contexte tenant, par construction.
 */
@Injectable()
export class MachineEnrollmentService {
  private readonly logger = new Logger(MachineEnrollmentService.name);

  constructor(
    private prisma: PrismaService,
    private readonly detected: DetectedDevicesRegistry,
    private readonly registry: JetsonRegistryService,
    private readonly gateway: EventsGateway,
  ) {}

  /**
   * Societe designee par le jeton, ou `null` sans jeton. Un jeton fourni mais
   * inconnu est REFUSE : retomber en silence sur « detecte » laisserait
   * l'installateur croire que son boitier est rattache.
   */
  private async companyFromToken(token: string | undefined) {
    const trimmed = token?.trim();
    if (!trimmed) return null;
    // `findFirst` : la colonne n'est pas `@unique` (UUID aleatoire, collision
    // sans objet), et l'ajouter couterait une migration pour rien.
    const company = await this.prisma.company.findFirst({
      where: { enrollmentToken: trimmed },
      select: { id: true, name: true },
    });
    if (!company) throw new UnauthorizedException('Jeton de societe invalide');
    return company;
  }

  private assertSecret(secret: string | undefined) {
    const expected = process.env.DEVICE_ENROLLMENT_SECRET;
    if (!expected) {
      // Fail-closed : sans secret configure, on refuse plutot que d'ouvrir
      // l'enrolement a tout le reseau.
      throw new UnauthorizedException("Enrolement desactive : DEVICE_ENROLLMENT_SECRET non configure");
    }
    if (!secret || secret !== expected) {
      throw new UnauthorizedException("Secret d'enrolement invalide");
    }
  }

  /** @param sourceIp adresse d'ou vient la requete — voir `DetectedDevice.sourceIp`. */
  async enroll(secret: string | undefined, data: EnrollDeviceDto, companyToken?: string, sourceIp?: string) {
    this.assertSecret(secret);
    const company = await this.companyFromToken(companyToken);

    // Boitier CONFIGURE : quelqu'un l'a declare ou adopte, il a donc une ligne.
    // On rafraichit sa presence sans jamais toucher a son allocation ni a son
    // affectation — un appareil qui redemarre ne doit pas se detacher de sa
    // machine.
    if (data.matricule) {
      const existing = await this.prisma.jetson.findUnique({
        where: { matricule: data.matricule },
        include: { machine: true, company: true },
      });
      if (existing) {
        // Seul cas ou le jeton touche un boitier connu : il est encore dans le
        // pool plateforme. Un boitier deja alloue ne change JAMAIS de societe
        // par l'appareil — ce serait un transfert sans decision d'admin.
        const allocate = company && !existing.companyId && !existing.machineId;
        const refreshed = await this.prisma.jetson.update({
          where: { id: existing.id },
          data: {
            ...(allocate ? { companyId: company.id } : {}),
            lastKnownIp: data.jetsonIp ?? existing.lastKnownIp,
            lastSeenAt: new Date(),
            ...(data.name ? { label: existing.label ?? data.name } : {}),
            raw: (data.sensors ? { sensors: data.sensors } : undefined) as never,
          },
          include: { machine: true, company: true },
        });
        if (allocate) {
          this.logger.log(`[ENROLE] ${existing.matricule} alloue a ${company.name} par jeton`);
          // Il vient d'entrer dans la flotte de la societe : la Flotte et le
          // selecteur d'affectation ouverts chez elle doivent le voir arriver.
          this.gateway.emitJetsonPresence(company.id, {
            id: existing.id,
            matricule: existing.matricule,
            online: true,
            lastSignalAt: new Date().toISOString(),
          });
        }
        return withDerivedStatus(refreshed);
      }
    }

    // Matricule inconnu, ou absent au tout premier demarrage : AUCUNE ecriture.
    //
    // Le boitier a besoin d'une identite pour publier, on lui en attribue donc
    // une — mais elle ne rejoint la flotte qu'a l'adoption. Auparavant on
    // creait la ligne ici, et chaque appareil qui se presentait par erreur (ou
    // qu'on relancait apres reflash) laissait un orphelin dans l'inventaire.
    //
    // Le registre est en memoire : un redemarrage du serveur oublie ce qui
    // n'avait pas ete decide, et l'appareil se represente au battement suivant.
    const matricule = data.matricule ?? randomUUID();

    // Enrolement AUTOMATIQUE : le jeton vaut decision d'adoption par la
    // societe qui l'a remis. Le boitier apparait aussitot AVAILABLE chez elle.
    if (company) {
      const created = await this.registry.adoptDetected(
        matricule,
        { companyId: company.id },
        { label: data.name, ip: data.jetsonIp, sensors: data.sensors },
      );
      this.gateway.emitJetsonPresence(company.id, {
        id: created.id,
        matricule,
        online: true,
        lastSignalAt: new Date().toISOString(),
      });
      const view = await this.prisma.jetson.findUniqueOrThrow({
        where: { id: created.id },
        include: { machine: true, company: true },
      });
      return withDerivedStatus(view);
    }

    const first = await this.detected.remember(matricule, {
      label: data.name?.trim() || null,
      ip: data.jetsonIp ?? null,
      sourceIp: sourceIp ?? null,
      source: 'announce',
      sensors: data.sensors ?? [],
    });
    // Le panneau « Détectés » ouvert le voit arriver sans relecture manuelle.
    if (first) this.gateway.emitDetectedChanged();
    const pairingCode = (await this.detected.get(matricule))?.pairingCode ?? null;
    this.logger.log(
      `[DETECTE] Boitier non configure — matricule ${matricule}, code d'appairage ${pairingCode}`,
    );

    // Meme forme de reponse que pour un boitier configure : l'appareil n'a pas
    // a connaitre son propre statut administratif pour fonctionner.
    return {
      matricule,
      label: data.name?.trim() || null,
      status: 'DETECTED' as const,
      // A afficher par l'appareil : l'admin de l'usine le saisit pour le
      // reclamer depuis l'onglet boitier d'une machine.
      pairingCode,
      online: true,
      companyId: null,
      machineId: null,
      lastKnownIp: data.jetsonIp ?? null,
    };
  }
}
