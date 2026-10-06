import { describe, expect, it } from 'vitest';
import { toPermissionCatalogue, toRoleBody } from './role.mapper';
import { grantBlocker, splitGrantable, summarizeRole, toggleGroup } from './role-grants';
import type { AccessRole } from './role.model';

const catalogue = toPermissionCatalogue({
  resources: { company: '🏢 Sociétés clientes', machine: '⚙️ Machines', ticket: '🎫 Tickets' },
  permissions: [
    { key: 'company:read', resource: 'company', label: 'Voir les sociétés', scope: 'platform' },
    { key: 'machine:read', resource: 'machine', label: 'Voir', scope: 'company' },
    { key: 'machine:delete', resource: 'machine', label: 'Supprimer', scope: 'company' },
    { key: 'ticket:read', resource: 'ticket', label: 'Voir', scope: 'company', contested: true },
  ],
});

/** Un SUPER_ADMIN detient les permissions plateforme — elles restent interdites sur un role de societe. */
const held = new Set(['company:read', 'machine:read', 'ticket:read']);

describe('catalogue', () => {
  it('groupe par ressource dans l ordre serveur et retire l emoji des libelles', () => {
    expect(catalogue.groups.map((g) => [g.resource, g.label, g.items.length])).toEqual([
      ['company', 'Sociétés clientes', 1],
      ['machine', 'Machines', 2],
      ['ticket', 'Tickets', 1],
    ]);
    expect(catalogue.byKey.get('ticket:read')?.contested).toBe(true);
  });
});

describe('on n accorde que ce qu on detient', () => {
  it('distingue plateforme, non detenue et inconnue', () => {
    expect(grantBlocker('machine:read', catalogue, held)).toBeNull();
    expect(grantBlocker('company:read', catalogue, held)).toBe('platform');
    expect(grantBlocker('machine:delete', catalogue, held)).toBe('not-held');
    expect(grantBlocker('ghost:do', catalogue, held)).toBe('unknown');
  });

  it('separe ce qui sera enregistre de ce qui serait refuse, sans doublon', () => {
    const split = splitGrantable(['machine:read', 'machine:delete', 'company:read', 'machine:read'], catalogue, held);
    expect(split.kept).toEqual(['machine:read']);
    expect(split.dropped).toEqual([
      { key: 'machine:delete', reason: 'not-held' },
      { key: 'company:read', reason: 'platform' },
    ]);
  });

  it('tout cocher ne touche que les cases attribuables', () => {
    const machine = catalogue.groups[1]!.items;
    expect(toggleGroup([], machine, held, true)).toEqual(['machine:read']);
    // Une permission deja presente mais non detenue n'est pas retiree par « tout décocher ».
    expect(toggleGroup(['machine:read', 'machine:delete'], machine, held, false)).toEqual(['machine:delete']);
  });
});

describe('resume et corps de role', () => {
  const role: AccessRole = {
    id: 'r',
    slug: 'custom:c:chef',
    name: 'Chef',
    description: null,
    companyId: 'c',
    isSystem: false,
    customized: false,
    scopeKind: 'COMPANY',
    permissions: ['machine:read', 'ticket:read'],
    userCount: 0,
  };

  it('compte les droits, les domaines et les droits herites', () => {
    expect(summarizeRole(role, catalogue)).toEqual({ count: 2, areas: ['Machines', 'Tickets'], contested: 1 });
  });

  it('n envoie companyId qu a la creation et quand il est connu', () => {
    const base = { name: ' Chef ', description: ' ', scopeKind: 'COMPANY' as const, permissions: ['a', 'a'] };
    expect(toRoleBody(base)).toEqual({ name: 'Chef', description: null, scopeKind: 'COMPANY', permissions: ['a'] });
    expect(toRoleBody({ ...base, companyId: null })).not.toHaveProperty('companyId');
    expect(toRoleBody({ ...base, companyId: 'c1' })).toHaveProperty('companyId', 'c1');
  });
});
