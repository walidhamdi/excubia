import { isJetsonOnline, jetsonStatus, JETSON_OFFLINE_AFTER_MS } from './jetson-status';

/**
 * Le statut est DERIVE. Ces tests fixent la table de verite : c'est le seul
 * endroit ou la definition de « disponible » ou « en service » est ecrite.
 */
describe('jetsonStatus', () => {
  const base = { lastHeartbeatAt: null, lastSeenAt: null };

  it('UNALLOCATED tant que le boitier n appartient a aucune societe', () => {
    expect(jetsonStatus({ ...base, companyId: null, machineId: null })).toBe('UNALLOCATED');
  });

  it('reste UNALLOCATED meme si un machineId trainait — l allocation prime', () => {
    // Etat impossible via l'API (le bind exige une allocation), mais la
    // fonction doit rester totale plutot que de mentir.
    expect(jetsonStatus({ ...base, companyId: null, machineId: 'm1' })).toBe('UNALLOCATED');
  });

  it('AVAILABLE une fois alloue, tant qu il ne surveille rien', () => {
    expect(jetsonStatus({ ...base, companyId: 'c1', machineId: null })).toBe('AVAILABLE');
  });

  it('BOUND des qu il surveille une machine', () => {
    expect(jetsonStatus({ ...base, companyId: 'c1', machineId: 'm1' })).toBe('BOUND');
  });
});

describe('isJetsonOnline', () => {
  const now = Date.now();
  const scope = { companyId: 'c1', machineId: null };

  it('hors ligne sans aucun signe de vie', () => {
    expect(isJetsonOnline({ ...scope, lastHeartbeatAt: null, lastSeenAt: null }, now)).toBe(false);
  });

  // « Recent » s'exprime PAR RAPPORT au seuil, jamais en millisecondes en dur :
  // ces tests ont casse le jour ou le seuil est passe de 2 min a 10 s, alors
  // que la regle qu'ils decrivent n'avait pas bouge.
  const recent = new Date(now - JETSON_OFFLINE_AFTER_MS / 2);

  it('en ligne sur un heartbeat MQTT recent', () => {
    expect(isJetsonOnline({ ...scope, lastHeartbeatAt: recent, lastSeenAt: null }, now)).toBe(true);
  });

  it('en ligne sur une sonde HTTP recente, sans heartbeat', () => {
    // Les deux presences comptent : un boitier peut repondre a l'une sans
    // l'autre, n'en retenir qu'une le declarerait mort a tort.
    expect(isJetsonOnline({ ...scope, lastHeartbeatAt: null, lastSeenAt: recent }, now)).toBe(true);
  });

  it('retient le signal le PLUS RECENT des deux', () => {
    const old = new Date(now - JETSON_OFFLINE_AFTER_MS - 1000);
    expect(isJetsonOnline({ ...scope, lastHeartbeatAt: old, lastSeenAt: recent }, now)).toBe(true);
  });

  it('hors ligne quand les deux signaux ont depasse le seuil', () => {
    const old = new Date(now - JETSON_OFFLINE_AFTER_MS - 1);
    expect(isJetsonOnline({ ...scope, lastHeartbeatAt: old, lastSeenAt: old }, now)).toBe(false);
  });
});
