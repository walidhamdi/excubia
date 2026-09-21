import { decideMlAlert } from './ml-alert-policy';

/**
 * La table de verite du chemin ML. Deux axes seulement — la transition
 * d'episode, et le fait que le detecteur a seuils couvrait deja la fenetre —
 * donc la table est petite et doit le rester.
 */
describe('decideMlAlert', () => {
  it('ouvre sur le front montant quand le seuil n a rien vu', () => {
    expect(decideMlAlert('opened', false)).toBe('open');
  });

  it('se tait sur le front montant si le seuil couvrait la fenetre', () => {
    // Le cas du surcourant rejoue : 12 A, le seuil a deja ouvert un ordre.
    expect(decideMlAlert('opened', true)).toBe('suppressed-by-threshold');
  });

  it('n ouvre RIEN pendant un episode en cours', () => {
    // Le point de tout l'anti-rebond : 60 s de fenetre glissant de 10 s, donc
    // un defaut soutenu repasse ici toutes les 10 s.
    expect(decideMlAlert('ongoing', false)).toBe('none');
    expect(decideMlAlert('ongoing', true)).toBe('none');
  });

  it('ferme sur le front descendant, que le seuil ait vu ou non', () => {
    // La fermeture ne depend PAS du seuil : c'est l'episode du modele qui se
    // termine, et il doit se fermer pour que la panne suivante soit detectable.
    expect(decideMlAlert('cleared', false)).toBe('close');
    expect(decideMlAlert('cleared', true)).toBe('close');
  });

  it('ne fait rien quand tout est normal', () => {
    expect(decideMlAlert('idle', false)).toBe('none');
    expect(decideMlAlert('idle', true)).toBe('none');
  });
});
