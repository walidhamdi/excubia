import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee des demandes de validation, element par element,
 * dans l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`)
 * selon ce qui est present : etat vide quand l'onglet n'a aucune demande,
 * reponse seulement sur une demande repondue, formulaire seulement si l'on est
 * destinataire d'une demande en attente (et selon son type : verdict de panne
 * ou motif d'arret). Les etapes de carte visent la PREMIERE carte.
 *
 * Les regles (types de question, expiration a 72 h, destinataires) suivent le
 * serveur (`validation-requests.service.ts`, `stop-reason.service.ts`) : les
 * modifier ensemble.
 */
/**
 * La premiere carte qui porte un formulaire : les etapes du formulaire restent
 * sur la meme demande (sinon « Motif de l'arret » viserait une autre carte que
 * « Verdict » et « Commentaire » quand les deux types de question sont en attente).
 */
const FIRST_FORM =
  '[data-tour="va-card"]:has([data-tour="va-form"]):not([data-tour="va-card"]:has([data-tour="va-form"]) ~ [data-tour="va-card"])';

export function buildValidationsTourSteps(): DriveStep[] {
  return [
    // --- En-tete ------------------------------------------------------------
    {
      element: '[data-tour="va-header"]',
      popover: {
        title: 'Demandes de validation',
        description:
          'Les questions posées aux techniciens sur ce qui s\'est réellement passé sur une machine. Leurs réponses servent d\'étiquettes pour entraîner et contrôler le modèle de détection. Le sous-titre indique si vous voyez toute la société ou seulement vos questions.',
        side: 'bottom',
      },
    },

    // --- Onglets ------------------------------------------------------------
    {
      element: '[data-tour="va-tab-PENDING"]',
      popover: {
        title: 'En attente',
        description:
          'Les questions qui attendent encore une réponse. Le compteur passe en orange dès qu\'il y en a au moins une.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="va-tab-ANSWERED"]',
      popover: {
        title: 'Répondues',
        description: 'Les questions déjà tranchées, avec la réponse donnée, son auteur et sa date.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="va-tab-EXPIRED"]',
      popover: {
        title: 'Expirées',
        description:
          'Les questions restées sans réponse pendant 72 h : passé ce délai, plus personne ne se souvient précisément des faits, elles sont donc closes.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="va-tab-ALL"]',
      popover: {
        title: 'Toutes',
        description: 'Toutes les demandes, quel que soit leur statut.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="va-empty"]',
      popover: {
        title: 'Rien à afficher',
        description: 'Aucune demande dans cet onglet. Les nouvelles questions apparaissent ici d\'elles-mêmes, sans recharger la page.',
        side: 'top',
      },
    },

    // --- Carte de demande ---------------------------------------------------
    {
      element: '[data-tour="va-card"]',
      popover: {
        title: 'Une demande',
        description:
          'Une carte par question. Le liseré de gauche indique son état : ambre en attente, vert répondue, gris expirée. La liste se met à jour en direct.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="va-card-title"]',
      popover: {
        title: 'Machine et question',
        description:
          'La machine, le type de question et la mesure concernée. « Panne réelle ? » suit une alerte capteur ; « Motif d\'arrêt » suit un arrêt inexpliqué de plus de 10 minutes.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="va-card-status"]',
      popover: {
        title: 'Statut',
        description: 'En attente (orange), Répondue (vert) ou Expirée (gris).',
        side: 'left',
      },
    },
    {
      element: '[data-tour="va-card-window"]',
      popover: {
        title: 'Période concernée',
        description:
          'Début et fin de l\'épisode sur lequel porte la question (« en cours » tant qu\'il dure), et depuis quand la question est posée.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="va-card-answer"]',
      popover: {
        title: 'Réponse',
        description: 'La réponse retenue, qui l\'a donnée et quand, avec son commentaire éventuel entre guillemets.',
        side: 'bottom',
      },
    },

    // --- Formulaire de reponse ----------------------------------------------
    {
      element: `${FIRST_FORM} [data-tour="va-form"]`,
      popover: {
        title: 'Répondre',
        description:
          'Visible seulement sur une demande en attente qui vous est adressée ; les choix proposés dépendent du type de question. Répondez avant 72 h, sinon la demande expire.',
        side: 'top',
      },
    },
    {
      element: `${FIRST_FORM} [data-tour="va-verdict"]`,
      popover: {
        title: 'Verdict',
        description:
          'Panne réelle, Fausse alarme ou Maintenance planifiée. Pour une panne réelle, vous pouvez préciser le type : usure roulement, surintensité, capteur défaillant ou perte de paquets.',
        side: 'top',
      },
    },
    {
      element: `${FIRST_FORM} [data-tour="va-stop-reason"]`,
      popover: {
        title: 'Motif de l\'arrêt',
        description: 'Pourquoi la machine s\'est arrêtée : Panne, Maintenance, Fin de poste ou Autre.',
        side: 'top',
      },
    },
    {
      element: `${FIRST_FORM} [data-tour="va-comment"]`,
      popover: {
        title: 'Commentaire',
        description: 'Facultatif, 500 caractères au maximum : ce que vous avez constaté sur place.',
        side: 'top',
      },
    },
    {
      element: `${FIRST_FORM} [data-tour="va-submit"]`,
      popover: {
        title: 'Envoyer la réponse',
        description: 'Enregistre la réponse ; la demande passe alors dans l\'onglet « Répondues ».',
        side: 'left',
      },
    },
  ];
}
