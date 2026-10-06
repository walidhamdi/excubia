import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { TagModule } from 'primeng/tag';
import type { EquippedMachine } from '@domain/system-health/system-health.model';
import { sensorLabel } from '@domain/events/event.model';
import { StatusTag } from '@shared/ui/status-tag';
import { DurationPipe } from '@shared/pipes/duration.pipe';

/** Un boitier lie a une machine : presence, constantes du dernier heartbeat, capteurs. */
@Component({
  selector: 'app-jetson-health-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TagModule, StatusTag, DatePipe, DecimalPipe, DurationPipe],
  host: { '[class]': "'presence-' + presence()" },
  styles: `
    :host {
      display: block;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-left: 3px solid var(--p-text-muted-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    :host(.presence-online) {
      border-left-color: var(--p-green-500);
    }
    :host(.presence-offline) {
      border-left-color: var(--p-red-500);
    }
    .head,
    .tags {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      flex-wrap: wrap;
    }
    .head {
      justify-content: space-between;
    }
    .name {
      font-weight: 600;
    }
    .meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
    }
    .vitals {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(5.5rem, 1fr));
      gap: 0.5rem;
      margin: 0.625rem 0;
      font-variant-numeric: tabular-nums;
    }
    dt {
      font-size: 0.6875rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
    }
    dd {
      margin: 0;
      font-weight: 700;
    }
    .lvl-warn {
      color: var(--p-orange-500);
    }
    .lvl-danger {
      color: var(--p-red-500);
    }
    .lvl-ok {
      color: var(--p-green-600);
    }
    a {
      font-size: 0.75rem;
      color: var(--p-primary-color);
    }
  `,
  template: `
    @let item = machine();
    <div class="head">
      <div>
        <span class="name">{{ item.machineName }}</span>
        <div class="meta" data-tour="jetson-meta">
          {{ item.zone ?? 'Sans zone' }} · {{ item.matricule }} · IP {{ item.ip ?? '—' }}
          @if (item.registeredAt) {
            · enregistré le {{ item.registeredAt | date: 'dd/MM/yyyy' }}
          }
        </div>
      </div>
      <div class="tags">
        @if (vitals(); as v) {
          @if (v.online) {
            <p-tag data-tour="jetson-presence" severity="success" [value]="'En ligne · ' + v.ageSeconds + ' s'" />
          } @else {
            <p-tag data-tour="jetson-presence" severity="danger" [value]="'Hors ligne · ' + (v.ageSeconds | duration)" />
          }
        } @else {
          <p-tag data-tour="jetson-presence" severity="secondary" value="Aucun heartbeat" />
        }
        <app-status-tag data-tour="jetson-machine-status" kind="machine" [value]="item.machineStatus" />
      </div>
    </div>

    @if (vitals(); as v) {
      <dl class="vitals">
        <div data-tour="jetson-uptime">
          <dt>Uptime</dt>
          <dd>{{ v.uptimeSeconds | duration }}</dd>
        </div>
        <div data-tour="jetson-temp">
          <dt>Température</dt>
          <dd [class]="'lvl-' + v.tempLevel">
            {{ v.cpuTempC === null ? '—' : (v.cpuTempC | number: '1.1-1') + ' °C' }}
          </dd>
        </div>
        <div data-tour="jetson-cpu">
          <dt>CPU</dt>
          <dd [class]="'lvl-' + v.cpuLevel">
            {{ v.cpuPercent === null ? '—' : (v.cpuPercent | number: '1.0-1') + ' %' }}
          </dd>
        </div>
        <div data-tour="jetson-memory">
          <dt>Mémoire</dt>
          <dd [class]="'lvl-' + v.memoryLevel">
            {{ v.memoryPercent === null ? '—' : (v.memoryPercent | number: '1.0-1') + ' %' }}
          </dd>
        </div>
      </dl>
    }

    <div class="tags" [attr.data-tour]="sensors().length ? 'jetson-sensors' : null">
      @for (sensor of sensors(); track sensor) {
        <p-tag severity="secondary" [value]="sensor" />
      }
      @if (vitals(); as v) {
        @if (v.cameras > 0) {
          <p-tag severity="info" [value]="v.cameras + ' caméra(s)'" />
        }
        @if (v.ocrActive) {
          <p-tag severity="info" value="OCR actif" />
        }
      }
      @if (item.ip) {
        <a data-tour="jetson-link" [href]="'http://' + item.ip + ':8080'" target="_blank" rel="noopener noreferrer"
          >Interface du boîtier ↗</a
        >
      }
    </div>
  `,
})
export class JetsonHealthCard {
  readonly machine = input.required<EquippedMachine>();
  protected readonly vitals = computed(() => this.machine().vitals);
  protected readonly presence = computed(() => {
    const vitals = this.vitals();
    return vitals === null ? 'unknown' : vitals.online ? 'online' : 'offline';
  });
  protected readonly sensors = computed(() =>
    this.machine().sensors.map((sensor) => sensorLabel(sensor.toUpperCase())),
  );
}
