export type FeedbackType =
  | 'TRUE_POSITIVE'
  | 'FALSE_POSITIVE_SENSOR'
  | 'FALSE_POSITIVE_STOP'
  | 'FALSE_POSITIVE_ENV'
  | 'FALSE_POSITIVE_OTHER'
  | 'PREVENTIVE'

export type ReportFormState = {
  action: string
  report: string
  photo: string
  feedbackType: FeedbackType
  feedbackSubcategory: string
  feedbackComment: string
}

export const INITIAL_REPORT_FORM: ReportFormState = {
  action: '',
  report: '',
  photo: '',
  feedbackType: 'TRUE_POSITIVE',
  feedbackSubcategory: '',
  feedbackComment: '',
}
