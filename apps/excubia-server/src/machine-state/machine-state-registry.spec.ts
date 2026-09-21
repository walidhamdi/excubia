import { MachineStateRegistry } from './machine-state-registry';

const at = (seconds: number) => seconds * 1000;
const M = 'm1';

describe('MachineStateRegistry', () => {
  let reg: MachineStateRegistry;
  beforeEach(() => {
    reg = new MachineStateRegistry();
  });

  const sensor = (status: any, t: number) =>
    reg.observe(M, 'SENSOR', { status }, at(t));
  const flag = (source: any, active: boolean, t: number) =>
    reg.observe(M, source, { active }, at(t));

  describe('précédence', () => {
    it('la perte de télémétrie prime sur tout', () => {
      sensor('RUNNING', 0);
      flag('FAULT', true, 1);
      flag('PLANNED', true, 1);
      flag('SLEEP', true, 1);
      const t = flag('LIVENESS', true, 2);
      expect(t.kind).toBe('changed');
      expect((t as any).opened.category).toBe('TELEMETRY_LOSS');
    });

    it('un arrêt planifié prime sur une panne', () => {
      sensor('RUNNING', 0);
      flag('FAULT', true, 1);
      expect(reg.current(M)!.category).toBe('ERROR');
      flag('PLANNED', true, 2);
      expect(reg.current(M)!.category).toBe('PLANNED_STOP');
    });

    it('le sommeil prime sur une panne mais pas sur le planifié', () => {
      flag('FAULT', true, 0);
      flag('SLEEP', true, 1);
      expect(reg.current(M)!.category).toBe('SLEEP');
      flag('PLANNED', true, 2);
      expect(reg.current(M)!.category).toBe('PLANNED_STOP');
    });

    it('tout ce qui n’est pas RUNNING est de l’arrêt', () => {
      sensor('OFF', 0);
      expect(reg.current(M)!.category).toBe('IDLE');
      // `rawStatus` conserve ce que disait le capteur — c'est ce qui permet
      // d'expliquer un désaccord avec la colonne `Machine.status`.
      expect(reg.current(M)!.rawStatus).toBe('OFF');
    });
  });

  describe('hystérésis', () => {
    it('ignore un basculement RUNNING→IDLE plus court que 30 s', () => {
      sensor('RUNNING', 0);
      expect(sensor('OFF', 10).kind).toBe('unchanged');
      expect(sensor('RUNNING', 20).kind).toBe('unchanged');
      expect(reg.current(M)!.category).toBe('RUNNING');
    });

    it('retient un basculement qui dure 30 s', () => {
      sensor('RUNNING', 0);
      expect(sensor('OFF', 10).kind).toBe('unchanged');
      const t = sensor('OFF', 40);
      expect(t.kind).toBe('changed');
      expect((t as any).opened.category).toBe('IDLE');
    });

    /**
     * ANTIDATAGE — le détail qui décide si les durées sont justes.
     * Sans lui, chaque frontière glisserait de 30 s : chaque arrêt paraîtrait
     * 30 s plus court et chaque marche 30 s plus longue, toujours dans le même
     * sens, donc jamais compensé.
     */
    it('antidate la période à la PREMIÈRE contribution, pas à la confirmation', () => {
      sensor('RUNNING', 0);
      sensor('OFF', 10);
      const t = sensor('OFF', 40) as any;
      expect(t.opened.startedAt).toBe(at(10));
      expect(t.opened.startedAt).not.toBe(at(40));
    });

    it('un aller-retour annule l’attente', () => {
      sensor('RUNNING', 0);
      sensor('OFF', 10);
      sensor('RUNNING', 15);
      sensor('OFF', 20);
      // L'attente a redémarré à t=20, donc t=45 ne fait que 25 s.
      expect(sensor('OFF', 45).kind).toBe('unchanged');
      expect(sensor('OFF', 51).kind).toBe('changed');
    });

    it('les états DÉCLARÉS contournent l’hystérésis, dans les deux sens', () => {
      sensor('RUNNING', 0);
      // Entrée immédiate.
      const entree = flag('PLANNED', true, 1) as any;
      expect(entree.kind).toBe('changed');
      expect(entree.opened.startedAt).toBe(at(1));
      // Sortie immédiate : retarder la FIN d'un arrêt gonflerait le temps
      // d'arrêt autant que retarder son début le réduirait.
      const sortie = flag('PLANNED', false, 5) as any;
      expect(sortie.kind).toBe('changed');
      expect(sortie.opened.category).toBe('RUNNING');
      expect(sortie.opened.startedAt).toBe(at(5));
    });

    it('une panne bascule immédiatement — elle est déjà anti-rebondie ailleurs', () => {
      sensor('RUNNING', 0);
      const t = flag('FAULT', true, 1) as any;
      expect(t.kind).toBe('changed');
      expect(t.opened.category).toBe('ERROR');
      expect(t.opened.startedAt).toBe(at(1));
    });
  });

  describe('hystérésis asymétrique de la panne', () => {
    // L'ENTRÉE est immédiate et la SORTIE confirmée. Sans cela, `anyFaulted`
    // retombant à false au premier relevé sain fermait la période aussitôt :
    // on mesurait en base des périodes `ERROR` de durationSec = 0.
    it('la sortie de panne est confirmée, puis ANTIDATÉE au retour réel', () => {
      sensor('RUNNING', 0);
      flag('FAULT', true, 10);

      // Retour à la normale à t=40 : rien ne bascule encore.
      expect(flag('FAULT', false, 40).kind).toBe('unchanged');
      expect(reg.tick(M, at(60)).kind).toBe('unchanged');

      const sortie = reg.tick(M, at(70)) as any;
      expect(sortie.kind).toBe('changed');
      expect(sortie.closed.category).toBe('ERROR');
      expect(sortie.opened.category).toBe('RUNNING');
      // La frontière est le retour réel (t=40), PAS sa confirmation (t=70).
      expect(sortie.opened.startedAt).toBe(at(40));
    });

    it('une rechute dans la fenêtre laisse UNE SEULE période continue', () => {
      sensor('RUNNING', 0);
      const entree = flag('FAULT', true, 10) as any;
      expect(entree.opened.startedAt).toBe(at(10));

      flag('FAULT', false, 20);
      flag('FAULT', true, 30); // rechute avant confirmation
      expect(reg.tick(M, at(100)).kind).toBe('unchanged');
      expect(reg.current(M)?.category).toBe('ERROR');
      expect(reg.current(M)?.startedAt).toBe(at(10));
    });

    it('un boîtier qui meurt PENDANT une panne passe muet sans attendre', () => {
      sensor('RUNNING', 0);
      flag('FAULT', true, 10);
      // Déclaration : elle prime sur la confirmation de sortie de panne.
      const mute = flag('LIVENESS', true, 20) as any;
      expect(mute.kind).toBe('changed');
      expect(mute.opened.category).toBe('TELEMETRY_LOSS');
      expect(mute.opened.startedAt).toBe(at(20));
    });
  });

  describe('délai de confirmation fourni par l’appelant', () => {
    it('une cadence rapide confirme RUNNING↔IDLE en 6 s', () => {
      reg.observe(M, 'SENSOR', { status: 'RUNNING' }, at(0), 6_000);
      expect(reg.observe(M, 'SENSOR', { status: 'OFF' }, at(10), 6_000).kind).toBe('unchanged');

      const t = reg.observe(M, 'SENSOR', { status: 'OFF' }, at(16), 6_000) as any;
      expect(t.kind).toBe('changed');
      expect(t.opened.category).toBe('IDLE');
      expect(t.opened.startedAt).toBe(at(10)); // toujours antidaté
    });

    it('sans cadence connue, on retombe sur les 30 s d’origine', () => {
      sensor('RUNNING', 0);
      sensor('OFF', 10);
      expect(reg.tick(M, at(30)).kind).toBe('unchanged');
      expect((reg.tick(M, at(41)) as any).kind).toBe('changed');
    });
  });

  describe('perte de télémétrie', () => {
    it('se referme dès qu’une trame arrive — il n’existe aucun événement de retour', () => {
      sensor('RUNNING', 0);
      flag('LIVENESS', true, 10);
      expect(reg.current(M)!.category).toBe('TELEMETRY_LOSS');
      const retour = sensor('RUNNING', 60) as any;
      expect(retour.kind).toBe('changed');
      expect(retour.opened.category).toBe('RUNNING');
    });

    it('n’est jamais confondue avec un arrêt machine', () => {
      flag('LIVENESS', true, 0);
      expect(reg.current(M)!.category).toBe('TELEMETRY_LOSS');
      expect(reg.current(M)!.category).not.toBe('IDLE');
    });
  });

  describe('tick', () => {
    /**
     * Une machine qui s'arrête net cesse d'émettre. Sans `tick`, son
     * basculement vers IDLE resterait éternellement en attente d'une
     * confirmation que plus personne ne viendrait donner.
     */
    it('confirme un basculement en attente sans nouvelle contribution', () => {
      sensor('RUNNING', 0);
      sensor('OFF', 10);
      expect(reg.tick(M, at(20)).kind).toBe('unchanged');
      expect(reg.tick(M, at(41)).kind).toBe('changed');
    });

    it('ne fait rien sur une machine inconnue', () => {
      expect(reg.tick('jamais-vue', at(0)).kind).toBe('unchanged');
    });
  });

  describe('reprise après redémarrage', () => {
    it('ne redécoupe pas une période reprise en deux', () => {
      reg.restore(M, { category: 'RUNNING', rawStatus: 'RUNNING', startedAt: at(0) });
      // La première trame après le redémarrage confirme le même état : elle ne
      // doit ni fermer ni rouvrir.
      expect(sensor('RUNNING', 100).kind).toBe('unchanged');
      expect(reg.current(M)!.startedAt).toBe(at(0));
    });
  });

  describe('isolation entre machines', () => {
    it('ne fait franchir aucune frontière', () => {
      reg.observe('a', 'SENSOR', { status: 'RUNNING' }, at(0));
      reg.observe('b', 'LIVENESS', { active: true }, at(0));
      expect(reg.current('a')!.category).toBe('RUNNING');
      expect(reg.current('b')!.category).toBe('TELEMETRY_LOSS');
      expect(reg.trackedMachines).toBe(2);
      reg.forget('a');
      expect(reg.current('a')).toBeNull();
      expect(reg.current('b')!.category).toBe('TELEMETRY_LOSS');
    });
  });

  describe('la première période', () => {
    it('n’en ferme aucune', () => {
      const t = sensor('RUNNING', 0) as any;
      expect(t.kind).toBe('changed');
      expect(t.closed).toBeNull();
    });
  });
});
