export const REPORT_ACTIONS = ['Réglage', 'Remplacement pièce', 'Nettoyage', 'Calibration', 'Reset', 'Autre'] as const

export type ReportAction = typeof REPORT_ACTIONS[number]
