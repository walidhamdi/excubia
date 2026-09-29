import type { Company, CompanyCreated } from './company.model';
import type { CompanyCreatedDto, CompanyDto } from './company.dto';
import type { CompanyRef } from '@core/models/company-ref.model';

/**
 * `_count` est optionnel cote serveur (absent sur certaines projections) et son
 * nom prefixe d'un underscore est un detail Prisma. Le domaine expose toujours
 * un objet `counts` complet : aucune vue n'a a tester sa presence.
 */
export const toCompany = (dto: CompanyDto): Company => ({
  id: dto.id,
  name: dto.name,
  slug: dto.slug,
  enrollmentToken: dto.enrollmentToken,
  isActive: dto.isActive,
  counts: {
    users: dto._count?.users ?? 0,
    zones: dto._count?.zones ?? 0,
    machines: dto._count?.machines ?? 0,
  },
});

/**
 * `PUT /companies/:id` renvoie la ligne SANS `_count` : on conserve les
 * compteurs connus plutot que de les remettre a zero.
 */
export const mergeCompanyUpdate = (previous: Company | undefined, dto: CompanyDto): Company => {
  const next = toCompany(dto);
  return dto._count || !previous ? next : { ...next, counts: previous.counts };
};

export const toCompanyRef = (company: Company): CompanyRef => ({
  id: company.id,
  name: company.name,
  slug: company.slug,
});

export const toCompanyCreated = (dto: CompanyCreatedDto): CompanyCreated => ({
  company: toCompany(dto.company),
  admin: { id: dto.admin.id, name: dto.admin.name, email: dto.admin.email },
});
