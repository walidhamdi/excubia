/** `Event` tel que renvoye par `/events`, `/machines/:id/timeline` et `event:new`. */
export interface EventDto {
  readonly id: string;
  readonly machineId: string;
  readonly sensorType: string;
  readonly data: unknown;
  readonly state?: string | null;
  readonly priority?: string | null;
  readonly imageUrl?: string | null;
  readonly createdAt: string;
  readonly machine?: { readonly id: string; readonly name: string } | null;
}
