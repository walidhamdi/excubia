import { ChangeDetectionStrategy, Component, effect, inject, input, output, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import type { Jetson } from '@domain/jetsons/jetsons.model';
import { CopyButton } from './copy-button';

export interface DeclareJetsonForm {
  readonly label: string;
  readonly matricule: string;
}

/**
 * Declaration d'un boitier — presentationnel, en deux temps : le formulaire,
 * puis le matricule obtenu (a flasher), affiche UNE fois avec copie.
 */
@Component({
  selector: 'app-declare-jetson-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, InputTextModule, MessageModule, CopyButton],
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      margin-bottom: 1rem;
    }
    label,
    .caption {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      line-height: 1.5;
      margin: 0 0 1rem;
    }
    .matricule {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.75rem;
      margin: 0.375rem 0 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-hover-background);
    }
    code {
      flex: 1;
      font-size: 0.9375rem;
      word-break: break-all;
    }
    .footer {
      display: flex;
      gap: 0.5rem;
      justify-content: flex-end;
    }
  `,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="!$event && close.emit()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '30rem' }"
      [breakpoints]="{ '575px': '95vw' }"
      [header]="declared() ? 'Boîtier déclaré' : 'Déclarer un boîtier'"
    >
      @if (declared(); as jetson) {
        <div class="caption">Matricule — à flasher sur le boîtier</div>
        <div class="matricule">
          <code>{{ jetson.matricule }}</code>
          <app-copy-button [value]="jetson.matricule" label="Copier" />
        </div>
        <p class="hint">
          C'est la seule chose à graver. Le déplacer ensuite d'une machine ou d'une usine à l'autre ne
          demandera plus d'y toucher.
        </p>
        <div class="footer">
          <p-button label="Terminé" (onClick)="close.emit()" />
        </div>
      } @else {
        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="field">
            <label for="declareLabel">Nom du boîtier (facultatif)</label>
            <input pInputText id="declareLabel" formControlName="label" placeholder="Jetson atelier 3" />
          </div>
          <div class="field">
            <label for="declareMatricule">Matricule (facultatif — si l'appareil en porte déjà un)</label>
            <input pInputText id="declareMatricule" formControlName="matricule" placeholder="Vide = généré par Excubia" />
          </div>
          <p class="hint">
            Vide : Excubia génère le matricule, à flasher ensuite sur l'appareil. Rempli : l'enregistrement
            correspondra à l'appareil qui porte déjà ce matricule. Un boîtier déjà détecté sur le réseau
            s'adopte, il ne se redéclare pas.
            <br />
            {{ targetCompanyName() ? 'Il sera alloué à « ' + targetCompanyName() + ' ».' : 'Sans société sélectionnée, il rejoint le pool plateforme.' }}
          </p>

          @if (failureMessage(); as message) {
            <p-message severity="error" [text]="message" styleClass="w-full" />
          }

          <div class="footer">
            <p-button label="Annuler" severity="secondary" [outlined]="true" (onClick)="close.emit()" />
            <p-button type="submit" label="Déclarer" [loading]="saving()" [disabled]="form.invalid || saving()" />
          </div>
        </form>
      }
    </p-dialog>
  `,
})
export class DeclareJetsonDialog {
  readonly visible = input.required<boolean>();
  readonly saving = input(false);
  readonly failureMessage = input<string | null>(null);
  readonly declared = input<Jetson | null>(null);
  readonly targetCompanyName = input<string | null>(null);

  readonly submitted = output<DeclareJetsonForm>();
  readonly close = output<void>();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    label: ['', Validators.maxLength(255)],
    matricule: ['', Validators.maxLength(255)],
  });

  constructor() {
    // Chaque ouverture repart d'un formulaire vide.
    effect(() => {
      if (this.visible()) untracked(() => this.form.reset({ label: '', matricule: '' }));
    });
  }

  protected submit(): void {
    if (this.form.invalid) return;
    this.submitted.emit(this.form.getRawValue());
  }
}
