import { supabase } from '../config/supabase'

const BUCKET = 'kyc-documents'
const MAX_BYTES = 8 * 1024 * 1024
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' }

export const KYC_ERROR_MESSAGES = {
  kyc_rate_limited: 'You have reached the limit for verification attempts. Please try again later.',
  kyc_under_review: 'Your verification is already under review by PESO. Please wait for the result.',
  kyc_already_verified: 'Your account is already verified.',
  kyc_in_progress: 'You already have a verification in progress. Please finish it or wait a few minutes before starting again.',
  kyc_invalid_file: 'Please upload a JPEG, PNG or PDF file that is 8 MB or smaller.',
  kyc_upload_failed: 'We could not upload your file. Please try again.',
  kyc_check_failed: 'We could not complete the check right now. Please try again.',
  kyc_unknown: 'Something went wrong starting your verification. Please try again.',
}

const RPC_CODES = ['kyc_rate_limited', 'kyc_under_review', 'kyc_already_verified', 'kyc_in_progress']

export class KycError extends Error {
  constructor(code, message) {
    super(message || KYC_ERROR_MESSAGES[code] || KYC_ERROR_MESSAGES.kyc_unknown)
    this.name = 'KycError'
    this.code = code
  }
}

/** Starts a KYC attempt; returns the submission id and the pose challenge to perform. */
export async function startKyc({ role, idType, businessDocType = null }) {
  const { data, error } = await supabase.rpc('kyc_start_submission', {
    p_role: role,
    p_id_type: idType,
    p_business_doc_type: businessDocType,
  })
  if (error) {
    const raw = String(error.message ?? '')
    const code = RPC_CODES.find(c => raw.includes(c)) || 'kyc_unknown'
    throw new KycError(code)
  }
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new KycError('kyc_unknown')
  return { submissionId: row.submission_id, pose: row.pose_challenge, expiresAt: row.challenge_expires_at }
}

/** Uploads one KYC file; returns the storage path. */
export async function uploadKycImage(userId, submissionId, kind, blob) {
  const ext = EXTENSIONS[blob?.type]
  if (!ext || blob.size > MAX_BYTES) throw new KycError('kyc_invalid_file')
  const path = `${userId}/${submissionId}/${kind}.${ext}`
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { upsert: false, contentType: blob.type })
  if (error) throw new KycError('kyc_upload_failed')
  return path
}

/** Asks the edge function to evaluate an uploaded submission. */
export async function runKycCheck(submissionId) {
  const { data, error } = await supabase.functions.invoke('kyc-verify', {
    body: { submission_id: submissionId },
  })
  if (error || !data) throw new KycError('kyc_check_failed')
  return { status: data.status, reasonCode: data.reason_code ?? null, userMessage: data.user_message ?? null }
}

/** The user's most recent KYC submission (with its id / business document types), or null. */
export async function getMyLatestKyc() {
  const { data, error } = await supabase.rpc('kyc_my_latest')
  if (error) throw new Error(error.message || 'Failed to load verification status')
  const row = Array.isArray(data) ? data[0] : data
  if (!row) return null
  return {
    id: row.id,
    status: row.status,
    reasonCode: row.reason_code ?? null,
    userMessage: row.user_message ?? null,
    createdAt: row.created_at,
    idType: row.id_type ?? null,
    businessDocType: row.business_doc_type ?? null,
  }
}
