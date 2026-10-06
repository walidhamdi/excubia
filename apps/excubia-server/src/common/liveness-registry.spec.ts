import { LivenessRegistry } from './liveness-registry';

describe('LivenessRegistry.claimOnlineAnnouncement', () => {
  it('annonce le retour en ligne une seule fois par front montant', () => {
    const registry = new LivenessRegistry();
    expect(registry.claimOnlineAnnouncement('j1')).toBe(false); // jamais vu

    registry.touch('j1', null, 0);
    expect(registry.claimOnlineAnnouncement('j1')).toBe(true);
    registry.touch('j1', null, 1_000);
    expect(registry.claimOnlineAnnouncement('j1')).toBe(false);

    // Silence au-dela de tout seuil : hors ligne, puis il reparle.
    expect(registry.takeNewlyOffline(10 * 60_000).map((d) => d.jetsonId)).toEqual(['j1']);
    registry.touch('j1', null, 10 * 60_000 + 1);
    expect(registry.claimOnlineAnnouncement('j1')).toBe(true);
  });
});
