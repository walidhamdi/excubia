import { describe, expect, it } from 'vitest';
import type { Company } from '@domain/companies/company.model';
import { filterCompanies } from './companies.store';

const company = (id: string, name: string, slug: string): Company => ({
  id,
  name,
  slug,
  enrollmentToken: 't',
  isActive: true,
  counts: { users: 0, zones: 0, machines: 0 },
});

describe('filterCompanies', () => {
  const companies = [company('1', 'Usine Sud', 'usine-sud'), company('2', 'Ateliers Électro', 'ateliers-electro')];

  it('trie par nom', () => {
    expect(filterCompanies(companies, '').map((c) => c.id)).toEqual(['2', '1']);
  });

  it('cherche dans le nom (sans accents) et le slug', () => {
    expect(filterCompanies(companies, 'electro').map((c) => c.id)).toEqual(['2']);
    expect(filterCompanies(companies, 'usine-s').map((c) => c.id)).toEqual(['1']);
  });
});
