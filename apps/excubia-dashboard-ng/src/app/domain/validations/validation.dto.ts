/**
 * `GET /validation-requests` — deux projections :
 *  - vue societe : `machine`, `answeredBy`, `targets` ;
 *  - ma file (`?assignedToMe`) : `machine`, `repairOrder`, SANS `targets` ni
 *    `answeredBy` (toutes les lignes me visent deja).
 */
export interface ValidationRequestDto {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly metric: string;
  readonly windowStart: string;
  readonly windowEnd: string | null;
  readonly createdAt: string;
  readonly label?: string | null;
  readonly faultType?: string | null;
  readonly answer?: string | null;
  readonly comment?: string | null;
  readonly answeredAt?: string | null;
  readonly machine?: { readonly id: string; readonly name: string; readonly matricule?: string } | null;
  readonly answeredBy?: { readonly id: string; readonly name: string } | null;
  readonly targets?: readonly { readonly userId: string; readonly reason?: string | null }[];
}

/** Corps de `POST /validation-requests/:id/answer` — `answerSchema`, `.or('label', 'answer')`. */
export interface AnswerBodyDto {
  readonly label?: string;
  readonly faultType?: string;
  readonly answer?: string;
  readonly comment?: string;
}
