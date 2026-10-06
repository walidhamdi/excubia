import { ChangeDetectionStrategy, Component, effect, input, output, untracked } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import type { EscalationLevel, LevelCommand, Recipient } from '@domain/escalation/escalation.model';
import { LevelFields } from '../level-fields/level-fields';
import { createLevelForm } from '../level-fields/level-form';

/**
 * Ajout ou modification d'UN niveau (`/escalation/levels`) — presentationnel.
 *
 * Complement du dialogue de regle pour un geste ponctuel depuis la carte
 * (« ajouter un superviseur au niveau 2 ») sans rouvrir toute la regle. Ici le
 * rang se saisit : il n'y a pas de liste dont la position le donnerait.
 */
@Component({
  selector: 'app-level-editor-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, MessageModule, LevelFields],
  styles: `
    p-message {
      display: block;
      margin-top: 0.75rem;
    }
    .footer {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
      margin-top: 1rem;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="onVisibleChange($event)"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '36rem', maxWidth: 'calc(100vw - 1rem)' }"
      [header]="(level() ? 'Modifier le niveau' : 'Ajouter un niveau') + ' — ' + ruleName()"
    >
      <form [formGroup]="form" (ngSubmit)="submit()">
        <app-level-fields
          [form]="form"
          prefix="level-editor"
          [recipients]="recipients()"
          [allRecipients]="allRecipients()"
          [recipientsUnavailable]="recipientsUnavailable()"
          [showRank]="true"
        />

        @if (failureMessage(); as message) {
          <p-message severity="error" [text]="message" />
        }

        <div class="footer">
          <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
          <p-button
            type="submit"
            [label]="level() ? 'Enregistrer' : 'Ajouter'"
            [loading]="saving()"
            [disabled]="saving()"
          />
        </div>
      </form>
    </p-dialog>
  `,
})
export class LevelEditorDialog {
  readonly visible = input.required<boolean>();
  readonly ruleName = input('');
  /** Null = ajout. */
  readonly level = input<EscalationLevel | null>(null);
  /** Rang propose pour un ajout (dernier + 1). */
  readonly nextRank = input(1);
  readonly recipients = input<readonly Recipient[]>([]);
  readonly allRecipients = input<readonly Recipient[]>([]);
  readonly recipientsUnavailable = input(false);
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly submitted = output<LevelCommand>();
  readonly close = output<void>();

  protected readonly form = createLevelForm();

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        const level = this.level();
        const rank = this.nextRank();
        this.form.reset({
          id: level?.id ?? null,
          name: level?.name ?? `Niveau ${rank}`,
          level: level?.level ?? rank,
          delayMinutes: level?.delayMinutes ?? 10,
          maxAttempts: level?.maxAttempts ?? 1,
          remindPrevious: level?.remindPrevious ?? true,
          channels: [...(level?.channels ?? ['push'])],
          userIds: [...(level?.userIds ?? [])],
        });
      });
    });
  }

  protected onVisibleChange(visible: boolean): void {
    if (!visible) this.close.emit();
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitted.emit({
      name: value.name.trim() || `Niveau ${value.level}`,
      level: Number(value.level),
      delayMinutes: Number(value.delayMinutes),
      maxAttempts: Number(value.maxAttempts),
      remindPrevious: value.remindPrevious,
      channels: value.channels,
      userIds: value.userIds,
    });
  }
}
