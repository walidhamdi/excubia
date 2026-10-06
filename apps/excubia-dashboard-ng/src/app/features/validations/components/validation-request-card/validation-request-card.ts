import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { StatusTag } from '@shared/ui/status-tag';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import {
  VALIDATION_KIND_LABELS,
  type AnswerCommand,
  type ValidationRequest,
} from '@domain/validations/validation.model';
import { ValidationAnswerForm } from '../validation-answer-form/validation-answer-form';

/** Une demande — presentationnel. Le formulaire n'apparait que si l'on peut repondre. */
@Component({
  selector: 'app-validation-request-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, StatusTag, RelativeTimePipe, ValidationAnswerForm],
  styles: `
    :host {
      display: block;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-left: 3px solid var(--accent);
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-background);
    }
    :host(.pending) {
      --accent: var(--p-amber-500);
    }
    :host(.answered) {
      --accent: var(--p-green-500);
    }
    :host(.expired) {
      --accent: var(--p-surface-400);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .title {
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
      flex-wrap: wrap;
      min-width: 0;
    }
    h2 {
      font-size: 0.9375rem;
      font-weight: 600;
      margin: 0;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.8125rem;
    }
    .meta {
      margin-top: 0.375rem;
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .answer {
      margin-top: 0.5rem;
      font-size: 0.875rem;
    }
    blockquote {
      margin: 0.25rem 0 0;
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
  `,
  host: {
    '[class.pending]': "request().status === 'PENDING'",
    '[class.answered]': "request().status === 'ANSWERED'",
    '[class.expired]': "request().status === 'EXPIRED'",
  },
  template: `
    <div class="head">
      <div class="title" data-tour="va-card-title">
        <h2>{{ request().machineName }}</h2>
        <span class="muted">{{ kindLabel() }}</span>
        <span class="muted">· {{ request().metric }}</span>
      </div>
      <app-status-tag data-tour="va-card-status" kind="validation" [value]="request().status" />
    </div>

    <div class="meta" data-tour="va-card-window">
      Fenêtre {{ request().windowStart | date: 'short' }} →
      {{ request().windowEnd ? (request().windowEnd | date: 'short') : 'en cours' }}
      · posée {{ request().createdAt | relativeTime }}
    </div>

    @if (request().answerText; as text) {
      <div class="answer" data-tour="va-card-answer">
        <strong>{{ text }}</strong>
        @if (request().answeredByName) {
          <span class="muted">
            — {{ request().answeredByName }}@if (request().answeredAt) {, {{ request().answeredAt | date: 'short' }}}
          </span>
        }
        @if (request().comment) {
          <blockquote>« {{ request().comment }} »</blockquote>
        }
      </div>
    }

    @if (answerable()) {
      <app-validation-answer-form
        data-tour="va-form"
        [requestId]="request().id"
        [kind]="request().kind"
        [sending]="sending()"
        [failureMessage]="failureMessage()"
        (submitted)="answered.emit($event)"
      />
    }
  `,
})
export class ValidationRequestCard {
  readonly request = input.required<ValidationRequest>();
  readonly answerable = input(false);
  readonly sending = input(false);
  readonly failureMessage = input<string | null>(null);

  readonly answered = output<AnswerCommand>();

  protected readonly kindLabel = computed(() => VALIDATION_KIND_LABELS[this.request().kind] ?? this.request().kind);
}
