/**
 * Commandes adressables a un boitier.
 *
 * Le canal de transport n'existe pas encore : le gateway MQTT souscrit mais
 * ne publie jamais. Les valeurs sont figees ici pour que l'UI et le futur lot
 * edge partagent le meme vocabulaire des le depart.
 */
export const JETSON_COMMANDS = ['power', 'refresh', 'check-sensors'] as const;

export type JetsonCommand = (typeof JETSON_COMMANDS)[number];
