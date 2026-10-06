import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { passThroughCache } from '../cache/cache.testing';

import { DowntimeService } from './downtime.service';

/**
 * LE CLOISONNEMENT DE `DowntimeService`.
 *
 * Ces agrégations passent par `$queryRaw`, qui contourne entièrement
 * l'extension de cloisonnement : pour elles, le `companyId` écrit dans la
 * requête est la SEULE protection. Le commentaire de `tenant-prisma.ts`
 * affirmait depuis le début qu'« une spec le vérifie » — elle n'existait pas,
 * et le service injectait `PrismaService` brut en rendant `companyIdScope`,
 * qui vaut `{}` pour un rôle tenant. Les totaux étaient donc inter-sociétés.
 *
 * On vérifie ici ce que la requête EMPORTE, pas ce qu'elle rend : c'est la
 * clause manquante qui était le défaut, et un test sur les lignes renvoyées
 * par une fausse base ne l'aurait jamais vu.
 */

/** Aplatit les valeurs d'un template `$queryRaw`, fragments `Prisma.sql` inclus. */
const collect = (values: unknown[]): unknown[] =>
  values.flatMap(v =>
    v !== null && typeof v === 'object' && Array.isArray((v as { values?: unknown[] }).values)
      ? collect((v as { values: unknown[] }).values)
      : [v],
  )

const makeService = () => {
  const raw: unknown[][] = []
  const prisma: any = {
    $queryRaw: (_strings: TemplateStringsArray, ...values: unknown[]) => {
      raw.push(collect(values))
      return Promise.resolve([])
    },
    machineStateSpan: { findFirst: async () => null, findMany: async () => [] },
    machine: { findFirst: async () => null },
  }
  return { service: new DowntimeService(prisma, passThroughCache), prisma, raw }
}

const WINDOW = { from: new Date('2026-01-10T00:00:00Z'), to: new Date('2026-01-20T00:00:00Z') }

const tenant: any = { id: 'u1', role: 'CLIENT_ADMIN', companyId: 'company-A' }
const superAdmin: any = { id: 'u0', role: 'SUPER_ADMIN', companyId: null }

describe('DowntimeService — cloisonnement du SQL brut', () => {
  it("injecte la société de l'appelant pour un rôle tenant", async () => {
    const { service, raw } = makeService()
    await service.summary({ ...WINDOW }, tenant)

    // Les DEUX agrégations — `summary` et `byReason` — doivent la porter.
    expect(raw).toHaveLength(2)
    for (const values of raw) expect(values).toContain('company-A')
  })

  it('un SUPER_ADMIN sans sélection lit toutes les sociétés', async () => {
    const { service, raw } = makeService()
    await service.summary({ ...WINDOW }, superAdmin)

    for (const values of raw) {
      expect(values.some(v => typeof v === 'string' && v.startsWith('company-'))).toBe(false)
    }
  })

  it('un SUPER_ADMIN qui sélectionne une société la voit injectée', async () => {
    const { service, raw } = makeService()
    await service.summary({ ...WINDOW, companyId: 'company-B' }, superAdmin)

    for (const values of raw) expect(values).toContain('company-B')
  })

  // Refusé, et non silencieusement corrigé : une requête qui demande ce
  // qu'elle n'a pas le droit d'avoir doit échouer fort, pas réussir avec une
  // autre signification.
  it("REFUSE un rôle tenant qui désigne une AUTRE société", async () => {
    const { service, raw } = makeService()
    await expect(
      service.summary({ ...WINDOW, companyId: 'company-B' }, tenant),
    ).rejects.toThrow(ForbiddenException)
    expect(raw).toHaveLength(0)
  })
})

describe('DowntimeService — état courant', () => {
  it("REFUSE une machine que l'appelant ne voit pas", async () => {
    const { service } = makeService() // `machine.findFirst` rend null
    await expect(service.current('machine-ailleurs', tenant)).rejects.toThrow(NotFoundException)
  })

  // « Aucune période ouverte » reste un ÉTAT et non une erreur : la machine
  // existe, elle n'a simplement rien d'ouvert. C'est la distinction que
  // l'ancien code rendait impossible, les deux cas donnant `span: null`.
  it('rend `span: null` pour une machine visible sans période ouverte', async () => {
    const { service, prisma } = makeService()
    prisma.machine.findFirst = async () => ({ id: 'machine-a-moi' })

    await expect(service.current('machine-a-moi', tenant)).resolves.toEqual({
      machineId: 'machine-a-moi',
      span: null,
      sinceSec: null,
    })
  })
})
