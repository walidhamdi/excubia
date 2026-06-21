import { Injectable } from '@nestjs/common';

/**
 * Per-machine in-memory dedup window for auto repair-order creation. Holds the
 * timestamp of the last successful repair-order creation per machine and
 * reports whether a new attempt falls inside the 30 s suppression window.
 *
 * Extracted from MqttGatewayService verbatim (pre-Phase-2:
 * mqtt-gateway.service.ts:12 + the inline `ticketLock` checks at L322-324,
 * L342). Behavior preserved 100%.
 *
 * Known limitation (audit BE-7): this is a RAM-only registry. Restart loses
 * the window; multi-instance deployments produce duplicate repair orders.
 * Replacing with a Redis-backed advisory lock is Phase 7 work — intentionally
 * deferred.
 */
@Injectable()
export class RepairOrderDedupRegistry {
  private static readonly WINDOW_MS = 30_000;

  private locks: Record<string, number> = {};

  /**
   * @returns the age in ms of the active lock for `machineId`, or `null` if
   *          there is no active lock (caller may proceed to create a repair
   *          order).
   */
  ageOfActiveLock(machineId: string, now: number = Date.now()): number | null {
    const last = this.locks[machineId];
    if (!last) return null;
    const age = now - last;
    return age < RepairOrderDedupRegistry.WINDOW_MS ? age : null;
  }

  acquire(machineId: string, now: number = Date.now()): void {
    this.locks[machineId] = now;
  }
}
