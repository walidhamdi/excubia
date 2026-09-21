import type { CurrentUser, Role } from '../types/domain'

/**
 * Prédicats de rôle pour l'UI.
 *
 * ⚠️ Purement cosmétique : masquer un bouton n'est PAS une protection. Le
 * serveur refuse de lui-même toute action interdite (403 / 404), et c'est lui
 * qui fait foi. Ces helpers évitent seulement de proposer une action qui
 * échouerait.
 */

export const isSuperAdmin = (u?: CurrentUser | null): boolean => u?.role === 'SUPER_ADMIN'
export const isClientAdmin = (u?: CurrentUser | null): boolean => u?.role === 'CLIENT_ADMIN'

/** Peut gérer zones, machines et personnel (dans le périmètre de son rôle). */
export const canManage = (u?: CurrentUser | null): boolean => isSuperAdmin(u) || isClientAdmin(u)

/**
 * Rôles qu'un CLIENT_ADMIN peut attribuer à son personnel. Miroir exact de
 * `CLIENT_ADMIN_GRANTABLE` côté serveur : ni SUPER_ADMIN ni CLIENT_ADMIN.
 * La création d'un CLIENT_ADMIN passe par la page Sociétés (SUPER_ADMIN only).
 */
export const STAFF_ROLES: { value: Role; label: string }[] = [
  { value: 'TECHNICIAN', label: '🔧 Technicien' },
  { value: 'CONTROLLER', label: '📋 Contrôleur' },
  { value: 'SUPERVISOR', label: '👔 Superviseur' },
]

export const roleLabel: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  CLIENT_ADMIN: 'Admin usine',
  SUPERVISOR: 'Superviseur',
  CONTROLLER: 'Contrôleur',
  TECHNICIAN: 'Technicien',
}
