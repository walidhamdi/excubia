import { describe, expect, it } from 'vitest';
import { mergeCompanyUpdate, toCompany } from './company.mapper';
import type { CompanyDto } from './company.dto';

const dto: CompanyDto = {
  id: 'company-a',
  name: 'Usine Nord',
  slug: 'usine-nord',
  enrollmentToken: 'token-1',
  isActive: true,
  createdAt: '2026-09-01T00:00:00.000Z',
};

describe('toCompany', () => {
  it('expose des compteurs a zero quand _count est absent', () => {
    expect(toCompany(dto).counts).toEqual({ users: 0, zones: 0, machines: 0 });
  });

  it('reprend _count quand il est present', () => {
    expect(toCompany({ ...dto, _count: { users: 3, zones: 2, machines: 7 } }).counts).toEqual({
      users: 3,
      zones: 2,
      machines: 7,
    });
  });
});

describe('mergeCompanyUpdate', () => {
  it('conserve les compteurs connus : PUT /companies/:id ne renvoie pas _count', () => {
    const previous = toCompany({ ...dto, _count: { users: 3, zones: 2, machines: 7 } });
    const merged = mergeCompanyUpdate(previous, { ...dto, name: 'Usine Sud', isActive: false });
    expect(merged.name).toBe('Usine Sud');
    expect(merged.isActive).toBe(false);
    expect(merged.counts).toEqual({ users: 3, zones: 2, machines: 7 });
  });

  it('sans version precedente, se contente du DTO', () => {
    expect(mergeCompanyUpdate(undefined, dto).counts).toEqual({ users: 0, zones: 0, machines: 0 });
  });
});
