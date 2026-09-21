import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { Request } from 'express';

/** Evenements traces. Chaine libre en base, union fermee ici. */
export type AuthEvent =
  | 'login.success'
  | 'login.failure'
  | 'login.locked'
  | 'token.refresh'
  | 'token.reuse-detected'
  | 'logout'
  | 'logout-all'
  | 'password.changed';

/** Ce qu'on retient de la requete : d'ou elle vient, avec quel client. */
export interface RequestContext {
  ip?: string;
  userAgent?: string;
}

/**
 * `x-forwarded-for` n'est digne de confiance QUE derriere un proxy de
 * confiance — n'importe qui peut l'envoyer. Il sert ici a tracer et a
 * regrouper les tentatives, jamais a autoriser : au pire un attaquant
 * fragmente son propre compteur de verrouillage, il n'obtient aucun acces.
 * Le verrouillage par compte, lui, ne depend pas de l'IP.
 */
export const readRequestContext = (req?: Request): RequestContext => {
  if (!req) return {};
  const forwarded = req.headers?.['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : undefined) ||
    req.ip ||
    req.socket?.remoteAddress;
  const agent = req.headers?.['user-agent'];
  return {
    ip: ip ?? undefined,
    // Tronque : un User-Agent est fourni par le client, donc de longueur
    // arbitraire. Une colonne texte sans borne est un vecteur de saturation.
    userAgent: typeof agent === 'string' ? agent.slice(0, 255) : undefined,
  };
};

/**
 * Journal des evenements d'authentification.
 *
 * Ecrit avec le client BRUT : ces lignes naissent avant qu'un contexte tenant
 * existe (un echec de login n'a pas de societe, et parfois pas de compte).
 *
 * Toute ecriture est « best effort » : une panne du journal ne doit jamais
 * empecher quelqu'un de se connecter, ni masquer la vraie erreur. Elle est
 * journalisee au niveau applicatif, ou la supervision la verra.
 */
@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: {
    event: AuthEvent;
    email: string;
    userId?: string | null;
    companyId?: string | null;
    detail?: string;
    ctx?: RequestContext;
  }): Promise<void> {
    try {
      await this.prisma.authAuditLog.create({
        data: {
          event: entry.event,
          // Normalise : sans cela « Admin@X » et « admin@x » comptent comme
          // deux comptes distincts a la lecture du journal.
          email: entry.email.toLowerCase(),
          userId: entry.userId ?? null,
          companyId: entry.companyId ?? null,
          detail: entry.detail,
          ip: entry.ctx?.ip,
          userAgent: entry.ctx?.userAgent,
        },
      });
    } catch (err) {
      this.logger.error(
        `Journal d'authentification indisponible (${entry.event}): ${(err as Error).message}`,
      );
    }
  }
}
