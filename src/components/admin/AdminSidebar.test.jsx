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

describe('AdminSidebar school items', () => {
    it('shows School Hiring to a sub-admin with view_school_hiring, and not Schools', () => {
        renderSidebar({ admin_level: 'sub-admin', permissions: ['view_school_hiring'] })
        expect(screen.getByRole('button', { name: 'School Hiring' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Schools' })).toBeNull()
    })

    it('hides School Hiring from a sub-admin without view_school_hiring', () => {
        renderSidebar({ admin_level: 'sub-admin', permissions: ['manage_schools', 'view_users'] })
        expect(screen.queryByRole('button', { name: 'School Hiring' })).toBeNull()
        expect(screen.getByRole('button', { name: 'Schools' })).toBeInTheDocument()
    })

    it('shows both to a super-admin and opens the section on click', () => {
        const onSectionChange = vi.fn()
        renderSidebar({ admin_level: 'admin', permissions: [] }, { onSectionChange })
        expect(screen.getByRole('button', { name: 'Schools' })).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'School Hiring' }))
        expect(onSectionChange).toHaveBeenCalledWith('school_hiring')
    })
})
