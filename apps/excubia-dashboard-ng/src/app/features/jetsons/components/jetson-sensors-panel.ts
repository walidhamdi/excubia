import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import type { JetsonSensorReport } from '@domain/jetsons/jetsons.model';

/**
 * Capteurs declares vs observes — LECTURE SEULE, presentationnel. Un appareil
 * produit ses propres donnees : on ne regle pas ses capteurs depuis Excubia.
 */
@Component({
  selector: 'app-jetson-sensors-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TagModule, MessageModule, RelativeTimePipe],
  styles: `
    h2 {
      font-size: 0.8125rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
      margin: 1rem 0 0.5rem;
    }
    .intro,
    .muted {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      line-height: 1.5;
    }
    .intro {
      margin: 0;
    }
    .chips {
      display: flex;
      gap: 0.375rem;
      flex-wrap: wrap;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.375rem;
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding: 0.5rem 0.75rem;
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-hover-background);
    }
    li.silent {
      border-left: 3px solid var(--p-orange-500);
    }
    .type {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
  `,
  template: `
    <p class="intro">
      Lecture seule : un boîtier simulé se règle dans le simulateur, un boîtier réel demanderait un canal de
      commande qui n'existe pas encore.
    </p>

    <h2>Déclarés à l'enrôlement</h2>
    @if (report().declared.length) {
      <div class="chips">
        @for (type of report().declared; track type) {
          <p-tag [value]="type" severity="secondary" />
        }
      </div>
    } @else {
      <div class="muted">L'appareil n'a annoncé aucun capteur.</div>
    }

    <h2>
      Observés dans la télémétrie
      @if (report().since) {
        <span class="muted"> — depuis l'affectation du {{ report().since | date: 'short' }}</span>
      }
    </h2>
    @if (!bound()) {
      <p-message severity="warn" text="Ce boîtier n'est lié à aucune machine : ses mesures ne sont rattachées à rien." />
    } @else if (!report().rows.length) {
      <p-message severity="warn" text="Aucune mesure reçue depuis l'affectation." />
    }
    <ul>
      @for (row of report().rows; track row.type) {
        <li [class.silent]="row.diagnostic === 'silent'">
          <span class="type">
            <p-tag [value]="row.type" [severity]="row.diagnostic === 'silent' ? 'warn' : 'info'" />
            @if (row.diagnostic === 'undeclared') {
              <span class="muted">non déclaré</span>
            }
          </span>
          @if (row.diagnostic === 'silent') {
            <span class="muted">déclaré, jamais reçu</span>
          } @else {
            <span class="muted">{{ row.count }} mesure(s) · dernière {{ row.lastAt | relativeTime }}</span>
          }
        </li>
      }
    </ul>
  `,
})
export class JetsonSensorsPanel {
  readonly report = input.required<JetsonSensorReport>();
  readonly bound = input(false);
}
