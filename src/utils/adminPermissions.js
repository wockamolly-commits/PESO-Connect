// Admin RBAC permission helpers.
//
// Design notes:
// - Both super-admins and sub-admins have role = 'admin' in public.users.
// - The admin_access table holds admin_level ('admin' | 'sub-admin') and a
//   permissions text[] for sub-admins.
// - Super-admins receive ALL permissions implicitly; no array check is needed.
// - Sub-admins only have the permissions listed in their permissions column.

export const ALL_PERMISSIONS = [
    'view_employer_overview',
    'view_jobseeker_overview',
    'view_overall_overview',
    'view_employers',
    'approve_employers',
    'reject_employers',
    'view_jobseekers',
    'approve_jobseekers',
    'reject_jobseekers',
    'review_kyc',
    'view_users',
    'export_jobseekers',
    'reverify_jobseeker_profiles',
    'reverify_employer_profiles',
    'view_skill_insights',
    'manage_job_fairs',
    'view_school_hiring',
    'manage_schools',
    'manage_admins',
    'manage_system_settings',
    'delete_users',
]

// Permissions that are auto-derived and hidden from the UI.
// 'reverify_profiles' gates the Reverification Queue sidebar section and is
// automatically granted when either reverify_jobseeker_profiles or
// reverify_employer_profiles is present.
// 'view_overview' gates the Overview sidebar section and is automatically
// granted when any of the three granular overview permissions is present.
export const DERIVED_PERMISSIONS = ['reverify_profiles', 'view_overview']

// Permissions that are always super-admin-only regardless of grants.
export const SUPER_ADMIN_ONLY_PERMISSIONS = [
    'manage_admins',
    'manage_system_settings',
    'view_overall_overview',
]

// Map each dashboard section ID to the permission that gates it. An array means
// any one of the listed permissions opens the section.
export const SECTION_PERMISSIONS = {
    overview: 'view_overview',
    // Identity verification (KYC) review queue for jobseekers and employers.
    // It replaced the old Employer Verification section.
    kyc: 'review_kyc',
    // Jobseeker credentials review (identity is checked in the kyc section).
    jobseekers: 'view_jobseekers',
    users: 'view_users',
    reverification: 'reverify_profiles',
    jobseeker_export: 'export_jobseekers',
    skill_insights: 'view_skill_insights',
    job_fairs: 'manage_job_fairs',
    // One Schools page holds both school features; either permission opens it
    // and the page shows only the tabs the admin may use.
    schools: ['view_school_hiring', 'manage_schools'],
    admin_management: 'manage_admins',
}

// Section ids that were merged into another section; old links still open it.
//   school_hiring -> schools (School Hiring and the directory share one page)
//   employers     -> kyc     (employer identity is reviewed in the KYC queue)
const SECTION_ALIASES = {
    school_hiring: 'schools',
    employers: 'kyc',
}

export const normalizeSection = (sectionId) => SECTION_ALIASES[sectionId] ?? sectionId

/**
 * Returns true when the given adminAccess record belongs to a super-admin.
 * Returns false for null/undefined (e.g. admin user whose access row is missing).
 *
 * @param {object|null} adminAccess - Row from public.admin_access, or null.
 */
export const isSuperAdmin = (adminAccess) => {
    if (!adminAccess) return false
    return adminAccess.admin_level === 'admin'
}

/**
 * Returns true when the current admin is allowed to perform the named action.
 *
 * Super-admins pass every check. Sub-admins pass only for permissions listed in
 * their permissions array. A missing adminAccess record (null) always returns false.
 *
 * @param {object|null} adminAccess - Row from public.admin_access, or null.
 * @param {string} permission - One of ALL_PERMISSIONS.
 */
export const hasAdminPermission = (adminAccess, permission) => {
    if (!adminAccess) return false
    if (adminAccess.admin_level === 'admin') return true
    if (!Array.isArray(adminAccess.permissions)) return false
    if (SUPER_ADMIN_ONLY_PERMISSIONS.includes(permission)) return false

    // ── Derived: view_overview (sidebar gate) ──
    // Granted when any of the three granular overview permissions is present,
    // or the legacy 'view_overview' string exists in the array.
    if (permission === 'view_overview') {
        return (
            adminAccess.permissions.includes('view_overview')
            || adminAccess.permissions.includes('view_employer_overview')
            || adminAccess.permissions.includes('view_jobseeker_overview')
            || adminAccess.permissions.includes('view_overall_overview')
        )
    }

    // ── Derived: reverify_profiles (sidebar gate) ──
    if (permission === 'reverify_profiles') {
        return (
            adminAccess.permissions.includes('reverify_profiles')
            || adminAccess.permissions.includes('reverify_jobseeker_profiles')
            || adminAccess.permissions.includes('reverify_employer_profiles')
        )
    }

    if (
        (permission === 'reverify_jobseeker_profiles' || permission === 'reverify_employer_profiles')
        && adminAccess.permissions.includes('reverify_profiles')
    ) {
        return true
    }

    return adminAccess.permissions.includes(permission)
}

// Explicit labels; every other key is humanized from its snake_case name.
const PERMISSION_LABELS = {
    review_kyc: 'Review identity verification (KYC)',
    view_school_hiring: 'View school hiring analytics',
    manage_schools: 'Manage schools',
}

/**
 * Converts a permission key to a human-readable label.
 * e.g. 'manage_system_settings' → 'Manage System Settings'
 *
 * @param {string} permission - One of ALL_PERMISSIONS.
 */
export const getPermissionLabel = (permission) =>
    PERMISSION_LABELS[permission] ?? permission
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')

/**
 * Returns the list of section IDs the current admin is allowed to see.
 *
 * @param {object|null} adminAccess - Row from public.admin_access, or null.
 * @returns {string[]} Array of section IDs from SECTION_PERMISSIONS.
 */
export const getVisibleAdminSections = (adminAccess) => {
    if (!adminAccess) return []
    return Object.entries(SECTION_PERMISSIONS)
        .filter(([, permission]) => (Array.isArray(permission)
            ? permission.some((p) => hasAdminPermission(adminAccess, p))
            : hasAdminPermission(adminAccess, permission)))
        .map(([sectionId]) => sectionId)
}

export const formatPermissionList = (permissions) => {
    if (!Array.isArray(permissions) || permissions.length === 0) return ''
    return permissions.map(getPermissionLabel).join(', ')
}
