// Human labels for the KYC option lists. The values must stay identical to
// ID_TYPES / BUSINESS_DOC_TYPES in supabase/functions/_shared/kycDecision.ts
// (kycConstants.test.js enforces this).
export const ID_TYPES = [
    { value: 'philsys', label: 'PhilSys National ID' },
    { value: 'drivers_license', label: "Driver's License" },
    { value: 'passport', label: 'Passport' },
    { value: 'umid', label: 'UMID' },
    { value: 'sss', label: 'SSS ID' },
    { value: 'prc', label: 'PRC ID' },
    { value: 'postal', label: 'Postal ID' },
    { value: 'voters', label: "Voter's ID" },
    { value: 'philhealth', label: 'PhilHealth ID' },
    { value: 'tin', label: 'TIN ID' },
    { value: 'senior_citizen', label: 'Senior Citizen ID' },
    { value: 'pwd', label: 'PWD ID' },
]

// ID types that carry no expiry date; must stay identical to NO_EXPIRY_ID_TYPES
// in kycDecision.ts and to the list in admin_kyc_decide (migration 202612100002).
export const NO_EXPIRY_ID_TYPES = ['philsys', 'senior_citizen', 'pwd']

export const BUSINESS_DOC_TYPES = [
    { value: 'dti', label: 'DTI Certificate of Business Name Registration' },
    { value: 'sec', label: 'SEC Certificate of Registration' },
    { value: 'mayors_permit', label: "Mayor's / Business Permit" },
    { value: 'bir_2303', label: 'BIR Form 2303 (Certificate of Registration)' },
]
