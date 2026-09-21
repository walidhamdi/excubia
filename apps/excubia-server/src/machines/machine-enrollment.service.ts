import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { withDerivedStatus } from '../jetsons/jetson-status';
import { DetectedDevicesRegistry } from '../jetsons/detected-devices.registry';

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
 * Le secret est desormais PLATEFORME et non par societe : au moment ou il se
 * presente, le boitier n'appartient a personne — lui demander le token d'une
 * societe supposerait resolu ce que l'enrolement precede.
 *
 * Client BRUT : aucun contexte tenant, par construction.
 */
@Injectable()
export class MachineEnrollmentService {
  private readonly logger = new Logger(MachineEnrollmentService.name);

  constructor(
    private prisma: PrismaService,
    private readonly detected: DetectedDevicesRegistry,
  ) {}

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

  async enroll(secret: string | undefined, data: EnrollDeviceDto) {
    this.assertSecret(secret);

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
        const refreshed = await this.prisma.jetson.update({
          where: { id: existing.id },
          data: {
            lastKnownIp: data.jetsonIp ?? existing.lastKnownIp,
            lastSeenAt: new Date(),
            ...(data.name ? { label: existing.label ?? data.name } : {}),
            raw: (data.sensors ? { sensors: data.sensors } : undefined) as never,
          },
          include: { machine: true, company: true },
        });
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
    this.detected.remember(matricule, {
      label: data.name?.trim() || null,
      ip: data.jetsonIp ?? null,
      source: 'announce',
      sensors: data.sensors ?? [],
    });
    this.logger.log(`[DETECTE] Boitier non configure — matricule ${matricule}, en attente d'adoption`);

    // Meme forme de reponse que pour un boitier configure : l'appareil n'a pas
    // a connaitre son propre statut administratif pour fonctionner.
    return {
      matricule,
      label: data.name?.trim() || null,
      status: 'DETECTED' as const,
      online: true,
      companyId: null,
      machineId: null,
      lastKnownIp: data.jetsonIp ?? null,
    };
  }
}
