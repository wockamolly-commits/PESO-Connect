import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import AdminSidebar from './AdminSidebar'

const renderSidebar = (adminAccess, props = {}) => render(
    <AdminSidebar
        activeSection="overview"
        sidebarOpen
        setSidebarOpen={vi.fn()}
        userData={{ name: 'Admin' }}
        adminAccess={adminAccess}
        onLogout={vi.fn()}
        onSectionChange={vi.fn()}
        {...props}
    />
)

describe('AdminSidebar verification items', () => {
    it('shows Identity Verification with the needs-review badge to an admin with review_kyc', () => {
        const onSectionChange = vi.fn()
        renderSidebar({ admin_level: 'sub-admin', permissions: ['review_kyc'] }, { onSectionChange, sectionBadges: { kyc: 4 } })
        const item = screen.getByRole('button', { name: /Identity Verification/ })
        expect(item).toHaveTextContent('4')
        fireEvent.click(item)
        expect(onSectionChange).toHaveBeenCalledWith('kyc')
    })

    it('hides Identity Verification without review_kyc', () => {
        renderSidebar({ admin_level: 'sub-admin', permissions: ['view_employers', 'view_jobseekers'] })
        expect(screen.queryByRole('button', { name: /Identity Verification/ })).toBeNull()
    })

    it('names the jobseeker item Jobseeker Credentials and has no Employer Verification', () => {
        renderSidebar({ admin_level: 'admin', permissions: [] })
        expect(screen.getByRole('button', { name: 'Jobseeker Credentials' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Jobseeker Verification/ })).toBeNull()
        expect(screen.queryByRole('button', { name: /Employer Verification/ })).toBeNull()
    })
})

describe('AdminSidebar school items', () => {
    it('shows a single Schools item to a sub-admin with only view_school_hiring', () => {
        renderSidebar({ admin_level: 'sub-admin', permissions: ['view_school_hiring'] })
        expect(screen.getByRole('button', { name: 'Schools' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'School Hiring' })).toBeNull()
    })

    it('shows Schools to a sub-admin with only manage_schools', () => {
        renderSidebar({ admin_level: 'sub-admin', permissions: ['manage_schools', 'view_users'] })
        expect(screen.getByRole('button', { name: 'Schools' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'School Hiring' })).toBeNull()
    })

    it('hides Schools from a sub-admin with neither school permission', () => {
        renderSidebar({ admin_level: 'sub-admin', permissions: ['view_users'] })
        expect(screen.queryByRole('button', { name: 'Schools' })).toBeNull()
    })

    it('shows one Schools item to a super-admin and opens the section on click', () => {
        const onSectionChange = vi.fn()
        renderSidebar({ admin_level: 'admin', permissions: [] }, { onSectionChange })
        expect(screen.getAllByRole('button', { name: 'Schools' })).toHaveLength(1)
        expect(screen.queryByRole('button', { name: 'School Hiring' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Schools' }))
        expect(onSectionChange).toHaveBeenCalledWith('schools')
    })
})
