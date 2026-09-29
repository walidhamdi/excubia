import type { ValidationRequest, ValidationTab } from '@domain/validations/validation.model';

export interface AnswerContext {
  /** Vue societe (`validation:read-all`) plutot que ma file. */
  readonly companyView: boolean;
  /** `validation:answer`. */
  readonly canAnswer: boolean;
  readonly userId: string | null;
}

/**
 * Le serveur repond 404 a quiconque n'est pas destinataire : on ne propose
 * donc le formulaire que dans ce cas. Dans ma file, toutes les lignes me
 * visent ; dans la vue societe, il faut figurer parmi les destinataires.
 */
export const isAnswerable = (request: ValidationRequest, context: AnswerContext): boolean => {
  if (request.status !== 'PENDING' || !context.canAnswer || !context.userId) return false;
  if (!context.companyView) return true;
  return request.targetUserIds?.includes(context.userId) ?? false;
};

export type StatusCounts = Readonly<Record<ValidationTab, number>>;

export const countByStatus = (requests: readonly ValidationRequest[]): StatusCounts => {
  const counts = { PENDING: 0, ANSWERED: 0, EXPIRED: 0, ALL: requests.length };
  for (const request of requests) {
    if (request.status === 'PENDING' || request.status === 'ANSWERED' || request.status === 'EXPIRED') {
      counts[request.status]++;
    }
  }
  return counts;
};

export const filterByTab = (
  requests: readonly ValidationRequest[],
  tab: ValidationTab,
): readonly ValidationRequest[] => (tab === 'ALL' ? requests : requests.filter((request) => request.status === tab));
