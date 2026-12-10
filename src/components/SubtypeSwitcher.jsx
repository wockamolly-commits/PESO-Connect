import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../config/supabase'
import { useAuth } from '../contexts/AuthContext'
import { SUBTYPES, ROLES, getProfileTable, getRegistrationRoute } from '../utils/roles'
import { RefreshCw, Search, Home, AlertCircle } from 'lucide-react'

const SubtypeSwitcher = () => {
    const { currentUser, userData, isUser, fetchUserData } = useAuth()
    const navigate = useNavigate()
    const [loading, setLoading] = useState(false)
    const [showConfirm, setShowConfirm] = useState(false)
    const [targetProfileComplete, setTargetProfileComplete] = useState(null)

    // Only render for user role with completed registration
    if (!isUser() || !userData?.registration_complete) return null

    const currentSubtype = userData.subtype
    const targetSubtype = currentSubtype === SUBTYPES.JOBSEEKER
        ? SUBTYPES.HOMEOWNER
        : SUBTYPES.JOBSEEKER

    const targetLabel = targetSubtype === SUBTYPES.JOBSEEKER ? 'Jobseeker' : 'Homeowner'
    const TargetIcon = targetSubtype === SUBTYPES.JOBSEEKER ? Search : Home

    // Check target profile state before showing confirm dialog
    const handleShowConfirm = async () => {
        const targetTable = getProfileTable(ROLES.USER, targetSubtype)
        const { data, error } = await supabase
            .from(targetTable)
            .select('registration_complete')
            .eq('id', currentUser.uid)
            .maybeSingle()
        if (error) {
            console.error('Failed to check target profile:', error)
            return
        }
        setTargetProfileComplete(data?.registration_complete === true)
        setShowConfirm(true)
    }

    const handleSwitch = async () => {
        setLoading(true)
        try {
            const targetTable = getProfileTable(ROLES.USER, targetSubtype)

            // Read target profile to determine state
            const { data: targetProfile } = await supabase
                .from(targetTable)
                .select('registration_complete')
                .eq('id', currentUser.uid)
                .maybeSingle()

            const isComplete = targetProfile?.registration_complete === true

            if (!isComplete) {
                // First time or abandoned — create profile row if needed
                await supabase
                    .from(targetTable)
                    .upsert({ id: currentUser.uid }, { onConflict: 'id', ignoreDuplicates: true })
            }

            // The server owns subtype + verification state, so the switch is an RPC
            const { error: switchError } = await supabase.rpc('switch_subtype', { p_target: targetSubtype })
            if (switchError) throw switchError

            // Refresh auth context
            await fetchUserData(currentUser.uid)

            setShowConfirm(false)
            if (isComplete) {
                navigate('/dashboard')
            } else {
                navigate(getRegistrationRoute(ROLES.USER, targetSubtype))
            }
        } catch (err) {
            console.error('Subtype switch failed:', err)
        } finally {
            setLoading(false)
        }
    }

    const confirmMessage = targetProfileComplete
        ? `Your ${targetLabel.toLowerCase()} profile will be restored.`
        : `You'll need to complete the ${targetLabel.toLowerCase()} registration process.`

    return (
        <div className="border border-gray-200 rounded-xl p-4 sm:p-6 bg-white">
            <h3 className="font-semibold text-gray-900 mb-2">Account Type</h3>
            <p className="text-sm text-gray-600 mb-4">
                You are currently registered as a <strong className="capitalize">{currentSubtype}</strong>.
                You can switch to {targetLabel} to access different features.
            </p>

            {!showConfirm ? (
                <button
                    type="button"
                    onClick={handleShowConfirm}
                    className="btn-secondary w-full sm:w-auto"
                >
                    <TargetIcon className="w-4 h-4" aria-hidden="true" />
                    Switch to {targetLabel}
                </button>
            ) : (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4" role="group" aria-label={`Switch to ${targetLabel}?`}>
                    <div className="flex items-start gap-3 mb-3">
                        <AlertCircle className="w-5 h-5 text-amber-700 flex-shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0">
                            <p className="text-sm font-semibold text-amber-900">
                                Switch to {targetLabel}?
                            </p>
                            <p className="text-sm text-amber-900 mt-1">
                                {confirmMessage} Your {currentSubtype} profile data will be preserved.
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <button
                            type="button"
                            onClick={handleSwitch}
                            disabled={loading}
                            aria-busy={loading}
                            className="btn-primary"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                            {loading ? 'Switching...' : 'Confirm Switch'}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setShowConfirm(false); setTargetProfileComplete(null) }}
                            disabled={loading}
                            className="btn-secondary"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}

export default SubtypeSwitcher
