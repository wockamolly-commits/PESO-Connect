import { describe, it, expect } from 'vitest'
import {
    isSuperAdmin,
    hasAdminPermission,
    getVisibleAdminSections,
    getPermissionLabel,
    formatPermissionList,
    normalizeSection,
    ALL_PERMISSIONS,
    SUPER_ADMIN_ONLY_PERMISSIONS,
    SECTION_PERMISSIONS,
} from './adminPermissions'
import * as adminPermissions from './adminPermissions'

const superAdminRow = {
    admin_level: 'admin',
    permissions: ALL_PERMISSIONS,
}

const subAdminWithAll = {
    admin_level: 'sub-admin',
    permissions: ALL_PERMISSIONS,
}

const subAdminReadOnly = {
    admin_level: 'sub-admin',
    permissions: ['view_employer_overview', 'view_employers', 'view_jobseeker_overview', 'view_jobseekers'],
}

const subAdminApproveEmployers = {
    admin_level: 'sub-admin',
    permissions: ['view_employers', 'approve_employers'],
}

describe('isSuperAdmin', () => {
    it('returns true for admin_level = admin', () => {
        expect(isSuperAdmin(superAdminRow)).toBe(true)
    })

    it('returns false for sub-admin', () => {
        expect(isSuperAdmin(subAdminReadOnly)).toBe(false)
    })

    it('returns false for null', () => {
        expect(isSuperAdmin(null)).toBe(false)
    })

    it('returns false for undefined', () => {
        expect(isSuperAdmin(undefined)).toBe(false)
    })
})

describe('hasAdminPermission', () => {
    it('super-admin passes every permission check', () => {
        for (const perm of ALL_PERMISSIONS) {
            expect(hasAdminPermission(superAdminRow, perm)).toBe(true)
        }
    })

    it('super-admin passes super-admin-only permissions', () => {
        for (const perm of SUPER_ADMIN_ONLY_PERMISSIONS) {
            expect(hasAdminPermission(superAdminRow, perm)).toBe(true)
        }
    })

    it('sub-admin with explicit permission passes that check', () => {
        expect(hasAdminPermission(subAdminApproveEmployers, 'approve_employers')).toBe(true)
        expect(hasAdminPermission(subAdminApproveEmployers, 'view_employers')).toBe(true)
    })

    it('supports the reverify_profiles permission', () => {
        const row = { admin_level: 'sub-admin', permissions: ['reverify_profiles'] }
        expect(hasAdminPermission(row, 'reverify_profiles')).toBe(true)
    })

    it('sub-admin fails for permissions not in their list', () => {
        expect(hasAdminPermission(subAdminApproveEmployers, 'approve_jobseekers')).toBe(false)
        expect(hasAdminPermission(subAdminApproveEmployers, 'manage_admins')).toBe(false)
    })

    it('sub-admin with delete_users in their list can exercise it', () => {
        const row = { admin_level: 'sub-admin', permissions: ['view_users', 'delete_users'] }
        expect(hasAdminPermission(row, 'delete_users')).toBe(true)
    })

    it('sub-admin without delete_users in their list is denied', () => {
        const row = { admin_level: 'sub-admin', permissions: ['view_users'] }
        expect(hasAdminPermission(row, 'delete_users')).toBe(false)
    })

    it('sub-admin is rejected for super-admin-only permissions even if listed', () => {
        // hasAdminPermission rejects SUPER_ADMIN_ONLY_PERMISSIONS for sub-admins
        // regardless of what's in their permissions array. This protects against
        // a rogue/compromised grant or stale cache containing an elevated permission.
        for (const perm of SUPER_ADMIN_ONLY_PERMISSIONS) {
            const row = { admin_level: 'sub-admin', permissions: [perm] }
            expect(hasAdminPermission(row, perm)).toBe(false)
        }
        // A super-admin row always returns true for the same permissions.
        for (const perm of SUPER_ADMIN_ONLY_PERMISSIONS) {
            expect(hasAdminPermission(superAdminRow, perm)).toBe(true)
        }
    })

    it('returns false for null adminAccess', () => {
        expect(hasAdminPermission(null, 'view_employer_overview')).toBe(false)
    })

    it('returns false when permissions array is empty', () => {
        const emptyRow = { admin_level: 'sub-admin', permissions: [] }
        expect(hasAdminPermission(emptyRow, 'view_employer_overview')).toBe(false)
    })

    it('returns false when permissions is not an array', () => {
        const malformed = { admin_level: 'sub-admin', permissions: null }
        expect(hasAdminPermission(malformed, 'view_employer_overview')).toBe(false)
    })

    it('delete_users is NOT in SUPER_ADMIN_ONLY_PERMISSIONS', () => {
        expect(SUPER_ADMIN_ONLY_PERMISSIONS).not.toContain('delete_users')
    })
})

describe('getVisibleAdminSections', () => {
    it('returns all sections for super-admin', () => {
        const visible = getVisibleAdminSections(superAdminRow)
        expect(visible).toEqual(expect.arrayContaining(Object.keys(SECTION_PERMISSIONS)))
        expect(visible.length).toBe(Object.keys(SECTION_PERMISSIONS).length)
    })

    it('returns only sections the sub-admin can access', () => {
        const visible = getVisibleAdminSections(subAdminReadOnly)
        expect(visible).toContain('overview')
        expect(visible).not.toContain('employers')
        expect(visible).not.toContain('kyc')
        expect(visible).toContain('jobseekers')
        expect(visible).not.toContain('admin_management')
        expect(visible).not.toContain('users')
    })

    it('returns empty array for null adminAccess', () => {
        expect(getVisibleAdminSections(null)).toEqual([])
    })

    it('returns empty array for sub-admin with no permissions', () => {
        const empty = { admin_level: 'sub-admin', permissions: [] }
        expect(getVisibleAdminSections(empty)).toEqual([])
    })

    it('admin_management section is super-admin only', () => {
        const noManage = { admin_level: 'sub-admin', permissions: ['view_employer_overview'] }
        expect(getVisibleAdminSections(noManage)).not.toContain('admin_management')

        const withManage = { admin_level: 'sub-admin', permissions: ['manage_admins'] }
        expect(getVisibleAdminSections(withManage)).not.toContain('admin_management')

        expect(getVisibleAdminSections(superAdminRow)).toContain('admin_management')
    })
})

describe('getPermissionLabel', () => {
    it('returns mapped labels for known permissions', () => {
        expect(getPermissionLabel('manage_system_settings')).toBe('Manage System Settings')
        expect(getPermissionLabel('view_employer_overview')).toBe('View Employer Overview')
        expect(getPermissionLabel('view_jobseeker_overview')).toBe('View Jobseeker Overview')
        expect(getPermissionLabel('view_overall_overview')).toBe('View Overall Overview')
        expect(getPermissionLabel('reverify_jobseeker_profiles')).toBe('Reverify Jobseeker Profiles')
        expect(getPermissionLabel('reverify_employer_profiles')).toBe('Reverify Employer Profiles')
    })

    it('humanizes unknown permission keys', () => {
        expect(getPermissionLabel('archive_old_records')).toBe('Archive Old Records')
    })
})

describe('reverification permissions', () => {
    it('are included in the full permission list', () => {
        expect(ALL_PERMISSIONS).toContain('reverify_jobseeker_profiles')
        expect(ALL_PERMISSIONS).toContain('reverify_employer_profiles')
    })

    it('are implicitly allowed for super-admins', () => {
        expect(hasAdminPermission(superAdminRow, 'reverify_jobseeker_profiles')).toBe(true)
        expect(hasAdminPermission(superAdminRow, 'reverify_employer_profiles')).toBe(true)
    })

    it('are grantable independently to sub-admins', () => {
        const row = { admin_level: 'sub-admin', permissions: ['reverify_jobseeker_profiles'] }
        expect(hasAdminPermission(row, 'reverify_jobseeker_profiles')).toBe(true)
        expect(hasAdminPermission(row, 'reverify_employer_profiles')).toBe(false)
    })

    it('accepts the legacy combined permission for backward compatibility', () => {
        const row = { admin_level: 'sub-admin', permissions: ['reverify_profiles'] }
        expect(hasAdminPermission(row, 'reverify_jobseeker_profiles')).toBe(true)
        expect(hasAdminPermission(row, 'reverify_employer_profiles')).toBe(true)
    })

    it('shows the reverification section when either role-specific permission is granted', () => {
        const jobseekerOnly = { admin_level: 'sub-admin', permissions: ['reverify_jobseeker_profiles'] }
        const employerOnly = { admin_level: 'sub-admin', permissions: ['reverify_employer_profiles'] }

        expect(getVisibleAdminSections(jobseekerOnly)).toContain('reverification')
        expect(getVisibleAdminSections(employerOnly)).toContain('reverification')
    })
})

describe('formatPermissionList', () => {
    it('formats permission arrays using display labels', () => {
        expect(formatPermissionList(['manage_admins', 'delete_users'])).toBe('Manage Admins, Delete Users')
    })

    it('returns an empty string for empty or invalid input', () => {
        expect(formatPermissionList([])).toBe('')
        expect(formatPermissionList(null)).toBe('')
    })

    it('reverification section requires reverify_profiles permission', () => {
        const noReverify = { admin_level: 'sub-admin', permissions: ['view_employer_overview'] }
        expect(getVisibleAdminSections(noReverify)).not.toContain('reverification')

        const withReverify = { admin_level: 'sub-admin', permissions: ['reverify_profiles'] }
        expect(getVisibleAdminSections(withReverify)).toContain('reverification')
    })
})

describe('granular overview permissions', () => {
    it('view_overview is derived when any granular overview permission is present', () => {
        const empOverview = { admin_level: 'sub-admin', permissions: ['view_employer_overview'] }
        const jsOverview = { admin_level: 'sub-admin', permissions: ['view_jobseeker_overview'] }

        expect(hasAdminPermission(empOverview, 'view_overview')).toBe(true)
        expect(hasAdminPermission(jsOverview, 'view_overview')).toBe(true)
    })

    it('view_overview is false when no overview permission is present', () => {
        const noOverview = { admin_level: 'sub-admin', permissions: ['view_employers'] }
        expect(hasAdminPermission(noOverview, 'view_overview')).toBe(false)
    })

    it('legacy view_overview string still derives view_overview', () => {
        const legacy = { admin_level: 'sub-admin', permissions: ['view_overview'] }
        expect(hasAdminPermission(legacy, 'view_overview')).toBe(true)
    })

    it('view_overall_overview is super-admin-only', () => {
        const subWithOverall = { admin_level: 'sub-admin', permissions: ['view_overall_overview'] }
        expect(hasAdminPermission(subWithOverall, 'view_overall_overview')).toBe(false)
        expect(hasAdminPermission(superAdminRow, 'view_overall_overview')).toBe(true)
    })

    it('overview section appears for sub-admin with employer overview permission', () => {
        const empOverview = { admin_level: 'sub-admin', permissions: ['view_employer_overview'] }
        expect(getVisibleAdminSections(empOverview)).toContain('overview')
    })

    it('overview section appears for sub-admin with jobseeker overview permission', () => {
        const jsOverview = { admin_level: 'sub-admin', permissions: ['view_jobseeker_overview'] }
        expect(getVisibleAdminSections(jsOverview)).toContain('overview')
    })
})

describe('KYC review permission', () => {
    it('is in the full permission list and gates the kyc section', () => {
        expect(ALL_PERMISSIONS).toContain('review_kyc')
        expect(SECTION_PERMISSIONS.kyc).toBe('review_kyc')
    })

    it('the old employers section is gone; jobseekers stays on view_jobseekers', () => {
        expect(SECTION_PERMISSIONS).not.toHaveProperty('employers')
        expect(SECTION_PERMISSIONS.jobseekers).toBe('view_jobseekers')
    })

    it('getVisibleAdminSections includes kyc only with review_kyc', () => {
        const withKyc = { admin_level: 'sub-admin', permissions: ['review_kyc'] }
        const withoutKyc = { admin_level: 'sub-admin', permissions: ['view_employers', 'approve_employers', 'view_jobseekers'] }
        expect(getVisibleAdminSections(withKyc)).toContain('kyc')
        expect(getVisibleAdminSections(withoutKyc)).not.toContain('kyc')
        expect(getVisibleAdminSections(superAdminRow)).toContain('kyc')
        expect(hasAdminPermission(superAdminRow, 'review_kyc')).toBe(true)
    })

    it('has a human label', () => {
        expect(getPermissionLabel('review_kyc')).toBe('Review identity verification (KYC)')
    })
})

describe('normalizeSection', () => {
    it('maps employers to kyc', () => {
        expect(normalizeSection('employers')).toBe('kyc')
    })

    it('maps school_hiring to schools and leaves other ids alone', () => {
        expect(normalizeSection('school_hiring')).toBe('schools')
        expect(normalizeSection('jobseekers')).toBe('jobseekers')
        expect(normalizeSection('kyc')).toBe('kyc')
    })
})

describe('school permissions', () => {
    it('are in the full permission list and both open the single Schools section', () => {
        expect(ALL_PERMISSIONS).toContain('view_school_hiring')
        expect(ALL_PERMISSIONS).toContain('manage_schools')
        expect(SECTION_PERMISSIONS).not.toHaveProperty('school_hiring')
        expect(SECTION_PERMISSIONS.schools).toEqual(['view_school_hiring', 'manage_schools'])
    })

    it('a sub-admin with only manage_schools sees the Schools section', () => {
        const row = { admin_level: 'sub-admin', permissions: ['manage_schools'] }
        const visible = getVisibleAdminSections(row)
        expect(visible).toContain('schools')
        expect(visible).not.toContain('school_hiring')
    })

    it('a sub-admin with only view_school_hiring sees the Schools section', () => {
        const row = { admin_level: 'sub-admin', permissions: ['view_school_hiring'] }
        expect(getVisibleAdminSections(row)).toContain('schools')
    })

    it('a sub-admin without the school permissions does not see the Schools section', () => {
        const visible = getVisibleAdminSections(subAdminReadOnly)
        expect(visible).not.toContain('schools')
        expect(visible).not.toContain('school_hiring')
    })

    it('a sub-admin granted every permission sees one Schools section, but not admin management', () => {
        const visible = getVisibleAdminSections(subAdminWithAll)
        expect(visible.filter((id) => id === 'schools')).toHaveLength(1)
        expect(visible).not.toContain('school_hiring')
        expect(visible).not.toContain('admin_management')
    })

    it('gate School Hiring by permission alone: there is no separate on/off switch', () => {
        expect(adminPermissions).not.toHaveProperty('SCHOOL_HIRING_ENABLED')
    })

    it('have human labels', () => {
        expect(getPermissionLabel('view_school_hiring')).toBe('View school hiring analytics')
        expect(getPermissionLabel('manage_schools')).toBe('Manage schools')
    })
})
