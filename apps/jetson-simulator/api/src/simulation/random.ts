/**
 * Aléa REPRODUCTIBLE du simulateur.
 *
 * Sans graine, deux exécutions de la vérification AR(1) donnent deux
 * autocorrélations différentes — et on ne sait plus si un écart vient du code
 * ou du tirage. Une graine fixe rend les nombres comparables d'un run à
 * l'autre, ce qui est la condition pour qu'ils veuillent dire quelque chose.
 *
 * `mulberry32` : cinq lignes, aucune dépendance, période 2³², distribution
 * uniforme suffisante pour de la simulation. On ne fait pas de cryptographie,
 * on fait un capteur qui bruite.
 */

/** Générateur uniforme [0,1) à partir d'un entier 32 bits. */
export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * Un flux PAR CAPTEUR, dérivé de la graine du boîtier.
 *
 * Indispensable : avec un flux unique partagé, l'ordre dans lequel les
 * `setInterval` se déclenchent déciderait des valeurs. Deux exécutions
 * ordonnanceraient différemment et la « reproductibilite » serait un mensonge.
 * Chaque capteur tire donc dans sa propre suite.
 */
export const streamFor = (seed: number, sensorId: string): (() => number) => {
  // FNV-1a 32 bits — de quoi disperser des uuid en entiers distincts.
  let hash = 0x811c9dc5;
  for (let i = 0; i < sensorId.length; i++) {
    hash ^= sensorId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return mulberry32((seed ^ hash) >>> 0);
};

/**
 * Tirage normal centré réduit, par Box-Muller.
 *
 * Le bruit d'un capteur réel est approximativement gaussien, pas uniforme.
 * Cela compte au-delà de l'esthétique : c'est ce qui rend exacte la relation
 * entre `noise` et l'écart-type stationnaire du processus (voir
 * `reading-generator.ts`), donc ce qui permet de garantir qu'un capteur sain
 * ne franchit jamais les seuils d'alarme d'Excubia.
 *
 * `Number.EPSILON` en plancher : `Math.log(0)` vaut -Infinity, et un tirage
 * nul, si rare soit-il, produirait un NaN qui se propagerait dans `prev` —
 * donc dans toutes les mesures suivantes.
 */
export const gaussian = (random: () => number): number => {
  const u = Math.max(random(), Number.EPSILON);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
