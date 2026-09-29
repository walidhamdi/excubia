/**
 * Miroir de `apps/excubia-server/src/auth/password.policy.ts` : 12 caracteres
 * minimum, dont au moins 4 differents. Le serveur reste juge (400) ; le
 * refleter ici evite un aller-retour voue a l'echec.
 *
 * Applique a la CREATION et au CHANGEMENT de mot de passe, jamais a la
 * connexion (un compte plus ancien que la politique doit pouvoir entrer).
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MIN_DISTINCT_CHARACTERS = 4;

/** Message d'erreur, ou `null` si le mot de passe respecte la politique. */
export const passwordPolicyError = (password: string): string | null => {
  if (password.length === 0) return 'Mot de passe requis.';
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Mot de passe trop court : ${MIN_PASSWORD_LENGTH} caractères minimum (${password.length} saisi${password.length > 1 ? 's' : ''}).`;
  }
  if (new Set(password).size < MIN_DISTINCT_CHARACTERS) {
    return `Mot de passe trop répétitif : au moins ${MIN_DISTINCT_CHARACTERS} caractères différents.`;
  }
  return null;
};
