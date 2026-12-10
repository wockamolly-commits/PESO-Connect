import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getMyLatestKyc } from '../../services/kycService'
import { getKycCopy, needsLatestKyc } from '../../utils/kycStatusCopy'

/** Loads the latest KYC submission only for statuses that show its reason/message. */
export function useLatestKyc(status) {
  const [latest, setLatest] = useState(null)
  useEffect(() => {
    if (!needsLatestKyc(status)) {
      setLatest(null)
      return undefined
    }
    let cancelled = false
    getMyLatestKyc()
      .then(row => { if (!cancelled) setLatest(row) })
      .catch(() => { if (!cancelled) setLatest(null) })
    return () => { cancelled = true }
  }, [status])
  return latest
}

/** Heading, optional extra line and action for a kyc_status. Renders nothing for other statuses. */
const KycStatusNotice = ({ status, className = '' }) => {
  const latest = useLatestKyc(status)
  const copy = getKycCopy(status, latest)
  if (!copy) return null
  return (
    <div className={className} data-testid="kyc-status-panel">
      <p className="font-semibold">{copy.heading}</p>
      {copy.extra && <p className="text-sm mt-1">{copy.extra}</p>}
      {copy.action && (
        <Link to={copy.action.to} className="btn-primary text-sm py-2.5 px-4 inline-flex items-center justify-center min-h-[44px] mt-3 w-full sm:w-auto">
          {copy.action.label}
        </Link>
      )}
    </div>
  )
}

export default KycStatusNotice
