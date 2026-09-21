import { FaultEpisodeRegistry } from './fault-episode-registry';

/**
 * La table de verite de « qu'est-ce qu'une panne ». C'est le seul endroit ou
 * la reponse est ecrite : un episode, pas une lecture, pas une machine.
 */
describe('FaultEpisodeRegistry', () => {
  let reg: FaultEpisodeRegistry;
  const T0 = 1_000_000;
  const at = (s: number) => T0 + s * 1000;

  beforeEach(() => { reg = new FaultEpisodeRegistry(); });

  it('ne signale rien tant que la metrique est normale', () => {
    expect(reg.observe('m1', 'CURRENT', false, at(0))).toBe('idle');
    expect(reg.observe('m1', 'CURRENT', false, at(2))).toBe('idle');
  });

  it('ouvre sur le front montant, une seule fois', () => {
    expect(reg.observe('m1', 'CURRENT', true, at(0))).toBe('opened');
    // Une panne de 30 s a 2 s d'echantillonnage : 15 lectures, 1 seul ordre.
    for (let t = 2; t <= 30; t += 2) {
      expect(reg.observe('m1', 'CURRENT', true, at(t))).toBe('ongoing');
    }
  });

  it('ferme sur le retour a la normale', () => {
    reg.observe('m1', 'CURRENT', true, at(0));
    expect(reg.observe('m1', 'CURRENT', false, at(10))).toBe('cleared');
    expect(reg.observe('m1', 'CURRENT', false, at(12))).toBe('idle');
  });

  it('rouvre pour une SECONDE panne, meme si la premiere n a pas ete traitee', () => {
    expect(reg.observe('m1', 'CURRENT', true, at(0))).toBe('opened');
    expect(reg.observe('m1', 'CURRENT', false, at(10))).toBe('cleared');
    // Au-dela de l'anti-rebond : c'est bien un nouvel episode.
    expect(reg.observe('m1', 'CURRENT', true, at(60))).toBe('opened');
  });

  it('ne rouvre pas sur une oscillation autour du seuil', () => {
    expect(reg.observe('m1', 'CURRENT', true, at(0))).toBe('opened');
    expect(reg.observe('m1', 'CURRENT', false, at(4))).toBe('cleared');
    // 2 s plus tard : le capteur bruite, pas une nouvelle panne.
    expect(reg.observe('m1', 'CURRENT', true, at(6))).toBe('ongoing');
    expect(reg.observe('m1', 'CURRENT', true, at(8))).toBe('ongoing');
  });

  it('compte les metriques separement : deux constats, deux episodes', () => {
    expect(reg.observe('m1', 'CURRENT', true, at(0))).toBe('opened');
    expect(reg.observe('m1', 'TOWER', true, at(0))).toBe('opened');
    expect(reg.observe('m1', 'CURRENT', true, at(2))).toBe('ongoing');
  });

  it('compte les machines separement', () => {
    expect(reg.observe('m1', 'CURRENT', true, at(0))).toBe('opened');
    expect(reg.observe('m2', 'CURRENT', true, at(0))).toBe('opened');
  });

  it('expose l etat courant', () => {
    expect(reg.isFaulted('m1', 'CURRENT')).toBe(false);
    reg.observe('m1', 'CURRENT', true, at(0));
    expect(reg.isFaulted('m1', 'CURRENT')).toBe(true);
    reg.observe('m1', 'CURRENT', false, at(10));
    expect(reg.isFaulted('m1', 'CURRENT')).toBe(false);
  });

  it('oublie une machine sans toucher aux autres', () => {
    reg.observe('m1', 'CURRENT', true, at(0));
    reg.observe('m2', 'CURRENT', true, at(0));
    reg.forget('m1');
    expect(reg.isFaulted('m1', 'CURRENT')).toBe(false);
    expect(reg.isFaulted('m2', 'CURRENT')).toBe(true);
  });

  describe('anyFaulted — ce qui DEFINIT la categorie ERROR de la ligne de temps', () => {
    it('est faux sur une machine jamais vue', () => {
      expect(reg.anyFaulted('inconnue')).toBe(false);
    });

    it('est vrai des qu UNE metrique est en panne', () => {
      reg.observe('m1', 'CURRENT', false, at(0));
      reg.observe('m1', 'VIBRATION', false, at(0));
      expect(reg.anyFaulted('m1')).toBe(false);

      reg.observe('m1', 'VIBRATION', true, at(2));
      expect(reg.anyFaulted('m1')).toBe(true);
    });

    it('reste vrai tant qu une seule metrique tient', () => {
      reg.observe('m1', 'CURRENT', true, at(0));
      reg.observe('m1', 'VIBRATION', true, at(0));
      reg.observe('m1', 'CURRENT', false, at(10));
      expect(reg.anyFaulted('m1')).toBe(true);
      reg.observe('m1', 'VIBRATION', false, at(12));
      expect(reg.anyFaulted('m1')).toBe(false);
    });

    it('ne franchit pas la frontiere entre machines', () => {
      reg.observe('m2', 'CURRENT', true, at(0));
      expect(reg.anyFaulted('m1')).toBe(false);
      expect(reg.anyFaulted('m2')).toBe(true);
    });

    /**
     * LE POINT DE TOUT LE DISPOSITIF. Une oscillation de 2 s autour du seuil —
     * exactement ce que produisent CURRENT et TOWER qui ecrivent le meme champ
     * toutes les 2 s — ne doit PAS refermer puis rouvrir la periode ERROR.
     * Rejouer le flux reel de MA-SK-02 donne 155 periodes de moins de 2 s si
     * on suit `Machine.status`, contre 7 episodes de 48 a 54 s si on suit ce
     * registre. Un filtre de duree pose apres coup n'en garderait aucune.
     */
    it('ignore une oscillation de 2 s : l episode ne se rouvre pas', () => {
      expect(reg.observe('m1', 'CURRENT', true, at(0))).toBe('opened');
      expect(reg.observe('m1', 'CURRENT', false, at(2))).toBe('cleared');
      expect(reg.anyFaulted('m1')).toBe(false);
      // Re-franchissement dans les 30 s : MEME episode, pas un nouveau.
      expect(reg.observe('m1', 'CURRENT', true, at(4))).toBe('ongoing');
      expect(reg.anyFaulted('m1')).toBe(true);
    });

    it('un acquittement manuel eteint la categorie', () => {
      reg.observe('m1', 'CURRENT', true, at(0));
      reg.observe('m1', 'TOWER', true, at(0));
      reg.acknowledge('m1', at(5));
      expect(reg.anyFaulted('m1')).toBe(false);
    });
  });

  /**
   * La couverture DANS LA DUREE, dont depend la deduplication du chemin ML.
   *
   * `isFaulted` ne repond qu'au present ; le modele, lui, juge une fenetre de
   * 60 s et parle ~60 s apres le debut du defaut — souvent apres que l'episode
   * a seuils s'est referme.
   */
  describe('wasFaultedSince', () => {
    it('est faux pour une metrique jamais vue', () => {
      expect(reg.wasFaultedSince('inconnue', 'CURRENT', at(0))).toBe(false);
    });

    it('est vrai tant que la panne dure, quelle que soit la borne', () => {
      reg.observe('m1', 'CURRENT', true, at(0));
      expect(reg.wasFaultedSince('m1', 'CURRENT', at(0))).toBe(true);
      expect(reg.wasFaultedSince('m1', 'CURRENT', at(100))).toBe(true);
    });

    it('reste vrai pour un episode CLOS pendant la fenetre', () => {
      // Le cas qui motive la methode : surcourant de 0 a 50 s, fenetre du
      // modele [0, 60]. Le seuil a deja ouvert un ordre ; il ne doit pas y en
      // avoir un second.
      reg.observe('m1', 'CURRENT', true, at(0));
      reg.observe('m1', 'CURRENT', false, at(50));
      expect(reg.wasFaultedSince('m1', 'CURRENT', at(0))).toBe(true);
    });

    it('est faux pour un episode clos AVANT la fenetre', () => {
      // Panne ancienne, sans rapport avec ce que le modele vient de juger :
      // elle ne doit pas faire taire le modele indefiniment.
      reg.observe('m1', 'CURRENT', true, at(0));
      reg.observe('m1', 'CURRENT', false, at(10));
      expect(reg.wasFaultedSince('m1', 'CURRENT', at(600))).toBe(false);
    });

    it('ne confond pas les metriques', () => {
      reg.observe('m1', 'CURRENT', true, at(0));
      expect(reg.wasFaultedSince('m1', 'ML_CURRENT', at(0))).toBe(false);
    });
  });
});
