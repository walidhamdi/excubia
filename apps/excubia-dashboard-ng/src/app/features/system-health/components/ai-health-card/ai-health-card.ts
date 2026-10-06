import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TagModule } from 'primeng/tag';
import type { AiHealth, AiLinkStatus } from '@domain/system-health/system-health.model';
import { formatRelative } from '@shared/pipes/relative-time.pipe';

type Severity = 'success' | 'warn' | 'danger' | 'secondary';

const STATUS: Record<AiLinkStatus, { label: string; severity: Severity }> = {
  ok: { label: 'Lié et répond', severity: 'success' },
  not_answering: { label: 'Lié, ne répond pas', severity: 'danger' },
  model_unavailable: { label: 'Lié, modèle non chargé', severity: 'danger' },
  unreachable: { label: 'Non lié', severity: 'danger' },
  not_configured: { label: 'Non configuré', severity: 'secondary' },
};

const TIME = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * Le modele IA (sidecar ML) : est-il LIE (le serveur le joint) et REPOND-il
 * (un score de test revient) ? Plus ce qu'en voit le pipeline reel —
 * disjoncteur, dernier score, fenetres ecrites sans score.
 *
 * `ai` null : `/ml/status` n'a pas repondu. Etat inconnu, pas « en panne ».
 */
@Component({
  selector: 'app-ai-health-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TagModule],
  host: { '[class]': "'lvl-' + (ai()?.level ?? 'unknown')" },
  styles: `
    :host {
      display: block;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-left: 3px solid var(--p-text-muted-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    :host(.lvl-ok) {
      border-left-color: var(--p-green-500);
    }
    :host(.lvl-warn) {
      border-left-color: var(--p-orange-500);
    }
    :host(.lvl-danger) {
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
    .meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
      overflow-wrap: anywhere;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
      gap: 0.5rem;
      margin: 0.625rem 0 0;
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
    .warn {
      color: var(--p-orange-500);
    }
    .danger {
      color: var(--p-red-500);
    }
    .error {
      font-size: 0.75rem;
      line-height: 1.5;
      padding: 0.5rem 0.75rem;
      margin-top: 0.625rem;
      border-left: 3px solid var(--p-red-400);
      background: var(--p-content-hover-background);
      overflow-wrap: anywhere;
    }
  `,
  template: `
    @if (ai(); as a) {
      <div class="head">
        <div data-tour="ai-version">
          <strong>{{ a.modelVersion ?? 'Version inconnue' }}</strong>
          <div class="meta">{{ a.url || 'ML_SIDECAR_URL vide' }}</div>
        </div>
        <div class="tags">
          <p-tag data-tour="ai-status" [severity]="status().severity" [value]="status().label" />
          @if (!a.scoringEnabled) {
            <p-tag data-tour="ai-mode" severity="secondary" value="Scoring désactivé" />
          } @else {
            <p-tag data-tour="ai-mode" severity="info" [value]="'Mode ' + a.mode" />
          }
        </div>
      </div>

      <dl>
        <div data-tour="ai-probe">
          <dt>Score de test</dt>
          <dd>{{ a.probeLatencyMs === null ? '—' : a.probeLatencyMs + ' ms' }}</dd>
        </div>
        <div data-tour="ai-breaker">
          <dt>Disjoncteur</dt>
          <dd [class.warn]="breakerUntil()">
            {{ breakerUntil() ? 'Ouvert jusqu’à ' + breakerUntil() : 'Fermé' }}
          </dd>
        </div>
        <div data-tour="ai-last-scored">
          <dt>Dernier score réel</dt>
          <dd>{{ lastScored() }}</dd>
        </div>
        <div data-tour="ai-unscored">
          <dt>Sans score ({{ a.unscoredSinceMinutes }} min)</dt>
          <dd [class.danger]="a.unscoredCount > 0">{{ a.unscoredCount }}</dd>
        </div>
      </dl>

      @if (a.error) {
        <div class="error" role="status" data-tour="ai-error">{{ a.error }}</div>
      }
    } @else {
      <div class="head">
        <span class="meta">Le serveur n'a pas pu rendre l'état du modèle.</span>
        <p-tag severity="secondary" value="État inconnu" />
      </div>
    }
  `,
})
export class AiHealthCard {
  readonly ai = input.required<AiHealth | null>();

  protected readonly status = computed(() => STATUS[this.ai()?.status ?? 'not_configured']);
  protected readonly breakerUntil = computed(() => {
    const until = this.ai()?.breakerOpenUntil;
    return until ? TIME.format(new Date(until)) : null;
  });
  // Recalcule a chaque sondage : `ai` est un objet neuf toutes les 10 s.
  protected readonly lastScored = computed(() => {
    const at = this.ai()?.lastScoredWindowAt;
    return at ? formatRelative(at) : 'Jamais';
  });
}
