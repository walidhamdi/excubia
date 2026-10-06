/**
 * « Meme reseau » au sens ou un admin d'usine peut l'affirmer sans materiel :
 * meme /24 en IPv4, adresse identique sinon.
 *
 * C'est ce qui autorise un CLIENT_ADMIN a voir et adopter un boitier detecte
 * qui n'appartient encore a personne. Un detecte d'une autre usine n'a aucune
 * raison de partager son reseau ; le montrer a tous les clients aurait laisse
 * le premier venu s'approprier l'appareil d'un autre.
 */

/** `::ffff:10.0.0.4` -> `10.0.0.4`, `::1` -> `127.0.0.1`. */
export const normalizeIp = (ip: string | null | undefined): string | null => {
  const trimmed = ip?.trim();
  if (!trimmed) return null;
  if (trimmed === '::1') return '127.0.0.1';
  return trimmed.replace(/^::ffff:/i, '');
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export const sameNetwork = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = normalizeIp(a);
  const y = normalizeIp(b);
  if (!x || !y) return false;
  const mx = IPV4.exec(x);
  const my = IPV4.exec(y);
  if (mx && my) return mx[1] === my[1] && mx[2] === my[2] && mx[3] === my[3];
  return x.toLowerCase() === y.toLowerCase();
};

/** Une des adresses du boitier partage-t-elle le reseau d'une des references ? */
export const onAnyNetwork = (
  candidates: readonly (string | null | undefined)[],
  references: readonly (string | null | undefined)[],
): boolean => candidates.some((c) => references.some((r) => sameNetwork(c, r)));
