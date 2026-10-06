/**
 * Quelle fiche de connaissance vaut pour une panne donnée (EXCUBIA-46).
 *
 * Le code erreur SEUL ne suffit pas : deux machines différentes peuvent
 * afficher le même code pour deux pannes sans rapport, et partageraient alors
 * une fiche — et ses solutions. Règle unique, partagée par la lecture
 * (`KnowledgeBaseHintProvider`) et l'écriture (`KnowledgeBaseRecorder`) :
 *
 *   1. même société, même code, même type ET même marque ;
 *   2. à défaut, une fiche GÉNÉRIQUE de la société (ni type ni marque) ;
 *   3. sinon, aucune.
 *
 * La société est filtrée explicitement : les deux appelants tournent aussi
 * hors requête HTTP (passerelle MQTT), sur un Prisma que rien ne scope.
 */
export interface KnowledgeMachine {
  readonly type?: string | null;
  readonly brand?: string | null;
  readonly companyId?: string | null;
}

interface KnowledgeCardLike {
  readonly machineType: string | null;
  readonly brand: string | null;
}

/**
 * Valeurs stockées sur une fiche créée automatiquement : chaîne vide et non
 * `null` quand la machine est inconnue — c'est ce qu'écrit le recorder.
 */
export const cardMachineValues = (
  machine: KnowledgeMachine | null | undefined,
) => ({
  machineType: machine?.type || '',
  brand: machine?.brand || '',
});

export const isGenericCard = (card: KnowledgeCardLike): boolean =>
  !card.machineType && !card.brand;

/** Filtre Prisma des fiches candidates : exacte OU générique, dans la société. */
export const cardCandidatesWhere = (
  errorCode: string,
  companyId: string,
  machine: KnowledgeMachine,
) => {
  const { machineType, brand } = cardMachineValues(machine);
  return {
    errorCode,
    companyId,
    OR: [
      { machineType, brand },
      {
        AND: [
          { OR: [{ machineType: null }, { machineType: '' }] },
          { OR: [{ brand: null }, { brand: '' }] },
        ],
      },
    ],
  };
};

/** Parmi les candidates, la fiche exacte d'abord, sinon la générique. */
export const pickCard = <T extends KnowledgeCardLike>(
  candidates: readonly T[],
  machine: KnowledgeMachine,
): T | undefined => {
  const { machineType, brand } = cardMachineValues(machine);
  return (
    candidates.find(
      (c) => c.machineType === machineType && c.brand === brand,
    ) ?? candidates.find(isGenericCard)
  );
};
