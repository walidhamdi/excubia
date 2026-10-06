import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { LiveMachinesStore } from '@core/realtime/live-machines.store';
import { EmptyState, ErrorState, LoadingState } from '@shared/ui/state-views';
import type { EscalationLevel, EscalationRule, LevelCommand, SaveRuleCommand } from '@domain/escalation/escalation.model';
import { EscalationCoveragePanel } from '../../components/escalation-coverage-panel/escalation-coverage-panel';
import { EscalationRuleCard } from '../../components/escalation-rule-card/escalation-rule-card';
import { RuleEditorDialog, type MachineOption } from '../../components/rule-editor-dialog/rule-editor-dialog';
import { LevelEditorDialog } from '../../components/level-editor-dialog/level-editor-dialog';
import { eligibleRecipients } from '../../escalation-view';
import { EscalationStore } from '../../escalation.store';

/**
 * Escalade — qui est prevenu, et dans quel ordre, quand une machine tombe.
 *
 * La couverture passe AVANT les regles : ce qu'on doit voir en arrivant n'est
 * pas ce qui est configure, mais ce qui ne l'est pas.
 */
@Component({
  selector: 'app-escalation-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    EmptyState,
    ErrorState,
    LoadingState,
    EscalationCoveragePanel,
    EscalationRuleCard,
    RuleEditorDialog,
    LevelEditorDialog,
  ],
  providers: [EscalationStore],
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
    }
    .intro {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin: 0;
      max-width: 60rem;
    }
    section {
      margin-bottom: 1rem;
    }
    h2 {
      font-size: 0.8125rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
      margin: 0 0 0.125rem;
    }
    .group-hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-bottom: 0.5rem;
    }
    .rules {
      display: grid;
      gap: 0.5rem;
    }
  `,
  template: `
    <app-escalation-coverage-panel
      data-tour="escalation-coverage"
      [coverage]="store.coverage()"
      [failureMessage]="store.coverageFailure()?.message ?? null"
      (retry)="store.loadCoverage(null)"
    />

    <div class="toolbar">
      <p class="intro" data-tour="escalation-intro">
        Le niveau 1 est alerté dès l'ouverture de l'ordre de réparation. Sans prise en charge, chaque niveau
        est réalerté après son attente autant de fois que prévu, en relançant les niveaux précédents, puis
        l'escalade passe au niveau suivant.
      </p>
      @if (canManage()) {
        <p-button
          data-tour="escalation-add"
          label="Ajouter une règle"
          icon="pi pi-plus"
          [disabled]="tenant.requiresCompanySelection()"
          (onClick)="openCreate()"
        />
      }
    </div>

    @if (store.loadFailure() && !store.entities().length) {
      <app-error-state [message]="store.loadFailure()!.message" (retry)="store.reload()" />
    } @else if (!store.loaded()) {
      <app-loading-state [rows]="3" />
    } @else if (!store.groups().length) {
      <app-empty-state message="Aucune règle d'escalade configurée : aucune panne ne préviendra personne." icon="pi pi-megaphone" />
    } @else {
      @for (group of store.groups(); track group.key) {
        <section [attr.aria-labelledby]="'group-' + $index">
          <h2 [id]="'group-' + $index" data-tour="escalation-group">{{ group.label }}</h2>
          @if (group.hint) {
            <div class="group-hint">{{ group.hint }}</div>
          }
          <div class="rules">
            @for (rule of group.rules; track rule.id) {
              <app-escalation-rule-card
                data-tour="escalation-rule"
                [rule]="rule"
                [recipientNames]="store.recipientNames()"
                [recipientsKnown]="!store.recipientsUnavailable()"
                [machineNames]="machineNames()"
                [canManage]="canManage()"
                (edit)="openEdit(rule)"
                (remove)="confirmDeleteRule(rule)"
                (addLevel)="openAddLevel(rule)"
                (editLevel)="openEditLevel(rule, $event)"
                (removeLevel)="confirmDeleteLevel(rule, $event)"
              />
            }
          </div>
        </section>
      }
    }

    <app-rule-editor-dialog
      [visible]="ruleEditorOpen()"
      [rule]="editedRule()"
      [machineOptions]="machineOptions()"
      [zoneOptions]="zoneOptions()"
      [recipients]="store.recipients()"
      [recipientsUnavailable]="store.recipientsUnavailable()"
      [saving]="store.saving()"
      [failureMessage]="ruleEditorOpen() ? (store.failure()?.message ?? null) : null"
      (submitted)="saveRule($event)"
      (close)="ruleEditorOpen.set(false)"
    />

    <app-level-editor-dialog
      [visible]="levelEditorOpen()"
      [ruleName]="levelRule()?.name ?? ''"
      [level]="editedLevel()"
      [nextRank]="nextRank()"
      [recipients]="levelRecipients()"
      [allRecipients]="store.recipients()"
      [recipientsUnavailable]="store.recipientsUnavailable()"
      [saving]="store.saving()"
      [failureMessage]="levelEditorOpen() ? (store.failure()?.message ?? null) : null"
      (submitted)="saveLevel($event)"
      (close)="levelEditorOpen.set(false)"
    />
  `,
})
export class EscalationPage {
  protected readonly store = inject(EscalationStore);
  protected readonly tenant = inject(TenantFacade);
  private readonly machines = inject(LiveMachinesStore);
  private readonly passwordConfirm = inject(PasswordConfirmService);
  protected readonly canManage = inject(PermissionService).can('escalation:manage');

  protected readonly ruleEditorOpen = signal(false);
  protected readonly editedRule = signal<EscalationRule | null>(null);
  protected readonly levelEditorOpen = signal(false);
  protected readonly levelRule = signal<EscalationRule | null>(null);
  protected readonly editedLevel = signal<EscalationLevel | null>(null);

  protected readonly machineNames = computed(
    () => new Map(this.machines.machines().map((machine) => [machine.id, machine.name])),
  );
  protected readonly machineOptions = computed((): readonly MachineOption[] =>
    this.machines.machines().map((machine) => ({
      value: machine.id,
      label: machine.zone ? `${machine.name} · ${machine.zone.name}` : machine.name,
    })),
  );
  /** Zones des machines et des regles existantes : l'appariement se fait sur ce libelle. */
  protected readonly zoneOptions = computed(() => {
    const names = new Set<string>();
    for (const machine of this.machines.machines()) if (machine.zone) names.add(machine.zone.name);
    for (const rule of this.store.entities()) if (rule.zone) names.add(rule.zone);
    return [...names].sort((a, b) => a.localeCompare(b, 'fr'));
  });
  protected readonly nextRank = computed(() => {
    const levels = this.levelRule()?.levels ?? [];
    return Math.min(20, Math.max(0, ...levels.map((level) => level.level)) + 1);
  });
  protected readonly levelRecipients = computed(() =>
    eligibleRecipients(this.store.recipients(), this.levelRule()?.zone ?? null),
  );

  constructor() {
    this.machines.ensureLoaded();
  }

  protected openCreate(): void {
    this.store.clearFailure();
    this.editedRule.set(null);
    this.ruleEditorOpen.set(true);
  }

  protected openEdit(rule: EscalationRule): void {
    this.store.clearFailure();
    this.editedRule.set(rule);
    this.ruleEditorOpen.set(true);
  }

  protected async saveRule(command: SaveRuleCommand): Promise<void> {
    const rule = this.editedRule();
    const saved = rule
      ? await this.store.updateRule(rule.id, command)
      : await this.store.createRule({ ...command, companyId: this.tenant.targetCompanyId() });
    if (saved) this.ruleEditorOpen.set(false);
  }

  protected async confirmDeleteRule(rule: EscalationRule): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer la règle',
      message: `La règle « ${rule.name} » et ses ${rule.levels.length} niveau(x) seront supprimés, ainsi que l'historique de notifications qui s'y rattache.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.deleteRule(rule.id);
  }

  protected openAddLevel(rule: EscalationRule): void {
    this.store.clearFailure();
    this.levelRule.set(rule);
    this.editedLevel.set(null);
    this.levelEditorOpen.set(true);
  }

  protected openEditLevel(rule: EscalationRule, level: EscalationLevel): void {
    this.store.clearFailure();
    this.levelRule.set(rule);
    this.editedLevel.set(level);
    this.levelEditorOpen.set(true);
  }

  protected async saveLevel(command: LevelCommand): Promise<void> {
    const rule = this.levelRule();
    if (!rule) return;
    const level = this.editedLevel();
    const saved = level
      ? await this.store.updateLevel(level.id, command)
      : await this.store.addLevel({ ...command, ruleId: rule.id });
    if (saved) this.levelEditorOpen.set(false);
  }

  protected async confirmDeleteLevel(rule: EscalationRule, level: EscalationLevel): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer le niveau',
      message: `Le niveau ${level.level} (« ${level.name} ») de la règle « ${rule.name} » sera supprimé, avec son historique de notifications.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.deleteLevel(level.id);
  }
}
