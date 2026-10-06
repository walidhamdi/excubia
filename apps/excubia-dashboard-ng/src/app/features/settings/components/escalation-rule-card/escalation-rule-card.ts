import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { StatusTag } from '@shared/ui/status-tag';
import {
  CHANNEL_LABELS,
  formatDuration,
  type EscalationLevel,
  type EscalationRule,
} from '@domain/escalation/escalation.model';

interface LevelRow {
  readonly level: EscalationLevel;
  readonly delay: string;
  readonly recipients: string;
  readonly hasRecipients: boolean;
  readonly channels: string;
}

/**
 * Une regle et son echelle — presentationnel.
 *
 * L'escalade est une SEQUENCE : on l'affiche comme une liste ordonnee (qui est
 * prevenu, quand, par quel canal) plutot qu'un compteur de niveaux, pour la
 * lire sans rien ouvrir.
 */
@Component({
  selector: 'app-escalation-rule-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TagModule, StatusTag],
  styles: `
    :host {
      display: block;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-background);
    }
    :host(.inactive) {
      opacity: 0.7;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .title {
      display: flex;
      align-items: center;
      gap: 0.375rem;
      flex-wrap: wrap;
    }
    h3 {
      font-size: 0.9375rem;
      font-weight: 600;
      margin: 0;
    }
    .criteria {
      margin-top: 0.25rem;
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .actions {
      display: flex;
      gap: 0.25rem;
      flex-wrap: wrap;
    }
    ol {
      list-style: none;
      margin: 0.625rem 0 0;
      padding: 0 0 0 0.625rem;
      border-left: 2px solid var(--p-content-border-color);
      display: grid;
      gap: 0.25rem;
    }
    li {
      display: grid;
      grid-template-columns: auto 6.5rem minmax(0, 1fr) auto auto;
      gap: 0.5rem;
      align-items: center;
      font-size: 0.8125rem;
    }
    @media (max-width: 640px) {
      li {
        grid-template-columns: auto 1fr auto;
      }
      li .channels,
      li .delay {
        grid-column: 2 / 3;
      }
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .warn {
      color: var(--p-amber-600);
    }
    .empty {
      margin-top: 0.625rem;
      padding-left: 0.625rem;
      border-left: 2px solid var(--p-red-300);
      font-size: 0.8125rem;
      color: var(--p-amber-600);
    }
    .level-actions {
      display: flex;
    }
  `,
  host: { '[class.inactive]': '!rule().isActive' },
  template: `
    <div class="head">
      <div>
        <div class="title" data-tour="rule-title">
          <h3>{{ rule().name }}</h3>
          @if (rule().isDefault) {
            <p-tag value="Par défaut" severity="warn" />
          }
          @if (!rule().isActive) {
            <p-tag value="Inactive" severity="secondary" />
          }
          @if (!rule().levels.length) {
            <p-tag value="Aucun niveau" severity="danger" />
          }
          @if (rule().priority) {
            <app-status-tag kind="priority" [value]="rule().priority" />
          }
        </div>
        <div class="criteria" data-tour="rule-criteria">{{ criteria() }}</div>
      </div>
      @if (canManage()) {
        <div class="actions" data-tour="rule-actions">
          <p-button label="Niveau" icon="pi pi-plus" size="small" [text]="true" (onClick)="addLevel.emit()" />
          <p-button
            label="Modifier"
            icon="pi pi-pencil"
            size="small"
            severity="secondary"
            [outlined]="true"
            (onClick)="edit.emit()"
          />
          <p-button
            icon="pi pi-trash"
            size="small"
            severity="danger"
            [text]="true"
            [ariaLabel]="'Supprimer la règle ' + rule().name"
            (onClick)="remove.emit()"
          />
        </div>
      }
    </div>

    @if (!rows().length) {
      <div class="empty" data-tour="rule-no-levels">
        Aucun niveau configuré : cette règle peut correspondre à une machine, mais elle ne préviendra personne.
      </div>
    } @else {
      <ol [attr.aria-label]="'Échelle de la règle ' + rule().name">
        @for (row of rows(); track row.level.id) {
          <li>
            <p-tag data-tour="level-rank" [value]="'N' + row.level.level" [severity]="row.level.duplicateRank ? 'warn' : 'info'" />
            <span class="delay" data-tour="level-delay">{{ row.delay }}</span>
            <span data-tour="level-recipients" [class.warn]="!row.hasRecipients">
              <i class="pi pi-user muted" aria-hidden="true"></i> {{ row.recipients }}
            </span>
            <span class="channels" data-tour="level-channels" [class.muted]="row.level.channels.length" [class.warn]="!row.level.channels.length">
              {{ row.channels }}
              @if (row.level.duplicateRank) {
                <span class="warn"> · rang en double</span>
              }
            </span>
            @if (canManage()) {
              <span class="level-actions" data-tour="level-actions">
                <p-button
                  icon="pi pi-pencil"
                  size="small"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'Modifier le niveau ' + row.level.level + ' de ' + rule().name"
                  (onClick)="editLevel.emit(row.level)"
                />
                <p-button
                  icon="pi pi-times"
                  size="small"
                  [text]="true"
                  severity="danger"
                  [ariaLabel]="'Supprimer le niveau ' + row.level.level + ' de ' + rule().name"
                  (onClick)="removeLevel.emit(row.level)"
                />
              </span>
            } @else {
              <span></span>
            }
          </li>
        }
      </ol>
    }
  `,
})
export class EscalationRuleCard {
  readonly rule = input.required<EscalationRule>();
  /** Noms des comptes, par id. */
  readonly recipientNames = input<ReadonlyMap<string, string>>(new Map());
  /** Faux si la liste du personnel n'a pas pu etre lue : on affiche un nombre plutot que « compte supprimé ». */
  readonly recipientsKnown = input(true);
  /** Noms des machines, par id — pour une regle qui vise une machine. */
  readonly machineNames = input<ReadonlyMap<string, string>>(new Map());
  readonly canManage = input(false);

  readonly edit = output<void>();
  readonly remove = output<void>();
  readonly addLevel = output<void>();
  readonly editLevel = output<EscalationLevel>();
  readonly removeLevel = output<EscalationLevel>();

  protected readonly criteria = computed(() => {
    const rule = this.rule();
    if (rule.machineId) return `Machine : ${this.machineNames().get(rule.machineId) ?? 'machine hors de la liste chargée'}`;
    const parts = [rule.zone ?? 'Toutes zones', rule.brand, rule.machineType].filter(Boolean);
    return parts.join(' · ');
  });

  protected readonly rows = computed((): readonly LevelRow[] => {
    const names = this.recipientNames();
    const known = this.recipientsKnown();
    return this.rule().levels.map((level) => {
      let recipients: string;
      if (!level.userIds.length) recipients = 'personne';
      else if (!known) recipients = `${level.userIds.length} destinataire(s)`;
      else {
        const resolved = level.userIds.map((id) => names.get(id) ?? 'compte supprimé');
        const extra = resolved.length - 3;
        recipients = resolved.slice(0, 3).join(', ') + (extra > 0 ? ` +${extra}` : '');
      }
      return {
        level,
        // L'attente suit CHAQUE alerte du niveau ; « ×3 » = trois alertes.
        delay:
          (level.maxAttempts > 1 ? `×${level.maxAttempts} · ` : '') +
          `attente ${formatDuration(level.delayMinutes)}`,
        recipients,
        hasRecipients: level.userIds.length > 0,
        channels: level.channels.length
          ? level.channels.map((channel) => CHANNEL_LABELS[channel] ?? channel).join(' · ')
          : 'aucun canal',
      };
    });
  });
}
