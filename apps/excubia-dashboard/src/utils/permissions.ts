import type { CurrentUser } from '../types/domain'

/**
 * Gating de l'interface PAR PERMISSION.
 *
 * ⚠️ Purement cosmétique — masquer un bouton n'est PAS une protection. Le
 * serveur refuse de lui-même toute action interdite (403 nommant la permission
 * manquante), et c'est lui qui fait foi. Ces helpers évitent seulement de
 * proposer une action qui échouerait.
 *
 * Remplace les prédicats par nom de rôle (`isClientAdmin`, `isController`…) :
 * avec des rôles désormais créés à la souris, « est-ce un admin ? » n'a plus de
 * réponse — la seule question qui en a une est « a-t-il le droit de faire
 * ceci ? ».
 */

export const can = (user: CurrentUser | null | undefined, permission: string): boolean =>
  !!user?.permissions?.includes(permission)

/** Au moins une des permissions listées. Pour les entrées de menu. */
export const canAny = (user: CurrentUser | null | undefined, ...permissions: string[]): boolean =>
  permissions.some(p => can(user, p))
