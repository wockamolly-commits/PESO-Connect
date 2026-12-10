import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { UserManagementSection, getUserStatus, getUserDisplayName } from './UserManagementSection'
import { buildAdminDirectoryParams } from '../../services/adminUserDirectoryService'
import { EMPTY_FILTERS } from './SearchAndFilters'

vi.mock('./DeleteUserModal', () => ({ DeleteUserModal: () => null }))

const users = [
    { id: 'e1', role: 'employer', subtype: null, name: 'Rep Name', company_name: 'Acme Farms', email: 'hr@acme.test', employer_status: 'approved', is_verified: false, created_at: '2026-05-01T00:00:00Z' },
    { id: 'j1', role: 'user', subtype: 'jobseeker', name: 'base', display_name: 'Juan Dela Cruz', email: 'juan@test.dev', jobseeker_status: 'rejected', is_verified: true, created_at: '2026-05-02T00:00:00Z' },
    { id: 'h1', role: 'user', subtype: 'homeowner', name: 'Maria Home', email: 'maria@test.dev', is_verified: true, created_at: '2026-05-03T00:00:00Z' },
    { id: 'a1', role: 'admin', subtype: null, name: 'Root Admin', email: 'root@test.dev', is_verified: false, created_at: '2026-05-04T00:00:00Z' },
]

const renderSection = (props = {}) =>
    render(
        <UserManagementSection
            allUsers={users}
            totalCount={81}
            hasMore
            searchQuery=""
            setSearchQuery={vi.fn()}
            filters={EMPTY_FILTERS}
            setFilters={vi.fn()}
            sortOrder="desc"
            setSortOrder={vi.fn()}
            onLoadMore={vi.fn()}
            {...props}
        />
    )

describe('buildAdminDirectoryParams', () => {
    it('sends the literal "all" role when no role filter is selected', () => {
        expect(buildAdminDirectoryParams({}).p_role).toBe('all')
        expect(buildAdminDirectoryParams({ role: 'all' }).p_role).toBe('all')
        expect(buildAdminDirectoryParams({ role: '' }).p_role).toBe('all')
    })

    it('passes through a specific role, status and trimmed search', () => {
        expect(buildAdminDirectoryParams({ role: 'homeowner', verificationStatus: 'pending', searchQuery: '  juan ' }))
            .toMatchObject({ p_role: 'homeowner', p_verification_status: 'pending', p_search: 'juan' })
        expect(buildAdminDirectoryParams({ verificationStatus: 'all' }).p_verification_status).toBeNull()
    })
})

describe('user row helpers', () => {
    it('reads status from the role profile, not users.is_verified', () => {
        expect(getUserStatus(users[0])).toBe('verified')  // employer approved, is_verified false
        expect(getUserStatus(users[1])).toBe('rejected')  // jobseeker rejected, is_verified true
        expect(getUserStatus(users[2])).toBe('verified')  // homeowner falls back to is_verified
        expect(getUserStatus(users[3])).toBe('pending')
        expect(getUserStatus({ role: 'employer' })).toBe('pending')
    })

    it('prefers company and profile names over the base name', () => {
        expect(getUserDisplayName(users[0])).toBe('Acme Farms')
        expect(getUserDisplayName(users[1])).toBe('Juan Dela Cruz')
        expect(getUserDisplayName(users[2])).toBe('Maria Home')
        expect(getUserDisplayName({ role: 'user', subtype: 'jobseeker' })).toBe('—')
    })
})

describe('UserManagementSection', () => {
    it('renders every row it is given, even when the search matched a field it does not show', () => {
        // Server-side search can match on representative name; the row must not be re-filtered away.
        renderSection({ searchQuery: 'rep name' })

        expect(screen.getByText('Acme Farms')).toBeInTheDocument()
        expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument()
        expect(screen.getAllByRole('row')).toHaveLength(users.length + 1)
    })

    it('shows loaded and total counts and offers to load the rest', () => {
        const onLoadMore = vi.fn()
        renderSection({ onLoadMore })

        expect(screen.getByText(/Showing/).textContent).toBe('Showing 4 of 81 users')
        fireEvent.click(screen.getByRole('button', { name: /Load more \(77 remaining\)/ }))
        expect(onLoadMore).toHaveBeenCalledTimes(1)
    })

    it('hides the load-more button when everything is loaded', () => {
        renderSection({ hasMore: false, totalCount: 4 })
        expect(screen.queryByRole('button', { name: /Load more/ })).not.toBeInTheDocument()
    })

    it('updates role and status filters through setFilters', () => {
        const setFilters = vi.fn()
        renderSection({ setFilters })

        fireEvent.click(screen.getByRole('combobox', { name: 'Filter by role' }))
        fireEvent.click(screen.getByRole('option', { name: 'Homeowners' }))
        fireEvent.click(screen.getByRole('combobox', { name: 'Filter by status' }))
        fireEvent.click(screen.getByRole('option', { name: 'Pending' }))

        expect(setFilters.mock.calls[0][0](EMPTY_FILTERS)).toMatchObject({ role: 'homeowner', verificationStatus: 'all' })
        expect(setFilters.mock.calls[1][0](EMPTY_FILTERS)).toMatchObject({ role: 'all', verificationStatus: 'pending' })
    })

    it('only offers the Admins role filter to super-admins', () => {
        const { unmount } = renderSection()
        fireEvent.click(screen.getByRole('combobox', { name: 'Filter by role' }))
        expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Homeowners' })).toBeInTheDocument()
        expect(within(screen.getByRole('listbox')).queryByRole('option', { name: 'Admins' })).not.toBeInTheDocument()
        unmount()

        renderSection({ canFilterAdmins: true })
        fireEvent.click(screen.getByRole('combobox', { name: 'Filter by role' }))
        expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Admins' })).toBeInTheDocument()
    })

    it('explains an empty result and lets the admin clear search and filters', () => {
        const setSearchQuery = vi.fn()
        const setFilters = vi.fn()
        renderSection({ allUsers: [], totalCount: 0, hasMore: false, searchQuery: 'zzz', setSearchQuery, setFilters })

        expect(screen.getByText('No users match your search or filters')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }))
        expect(setSearchQuery).toHaveBeenCalledWith('')
        expect(setFilters.mock.calls[0][0]({ ...EMPTY_FILTERS, role: 'employer' })).toMatchObject({ role: 'all', verificationStatus: 'all' })
    })

    it('shows a load error with retry instead of an empty table', () => {
        const onRetry = vi.fn()
        renderSection({ allUsers: [], totalCount: 0, hasMore: false, loadError: 'permission denied', onRetry })

        expect(screen.getByText('Could not load users')).toBeInTheDocument()
        expect(screen.getByText('permission denied')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /Retry/ }))
        expect(onRetry).toHaveBeenCalledTimes(1)
    })

    it('only shows delete for other non-super-admin users when permitted', () => {
        renderSection({
            canDeleteUsers: true,
            currentUserId: 'h1',
            adminAccessRows: [{ user_id: 'a1', admin_level: 'admin' }],
        })

        expect(screen.getAllByTitle('Delete user')).toHaveLength(2) // e1 and j1; not self (h1), not super-admin (a1)
    })
})
