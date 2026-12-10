// Which KYC email (if any) a kyc_status notification row sends from the
// notifications webhook of send-notification-email. Pure, so Vitest can run it.
//
// Only admin decisions (admin_kyc_decide -> data.source = 'admin') are emailed
// here: the automatic checker (kyc-verify) sends its own email, so emailing
// 'auto' rows would send it twice. Name-change notices (outcome 'required')
// and anything else send nothing.
//
// Pass the row as READ FROM THE DATABASE, never the webhook payload.

export type KycEmailTemplate = 'KYC_APPROVED' | 'KYC_REJECTED' | 'KYC_UNDER_REVIEW'

export interface KycNotificationRow {
  type?: string | null
  data?: Record<string, unknown> | null
}

const BY_OUTCOME: Record<string, KycEmailTemplate> = {
  approved: 'KYC_APPROVED',
  rejected: 'KYC_REJECTED',
  needs_review: 'KYC_UNDER_REVIEW',
}

export function kycEmailTemplateFor(row: KycNotificationRow | null | undefined): KycEmailTemplate | null {
  if (!row || row.type !== 'kyc_status') return null
  const data = row.data ?? {}
  if (data.source !== 'admin') return null
  return BY_OUTCOME[String(data.outcome ?? '')] ?? null
}
