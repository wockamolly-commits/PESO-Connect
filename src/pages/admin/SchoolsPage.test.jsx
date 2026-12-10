import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('./SchoolHiring', () => ({
    default: ({ canManageSchools, onOpenSchools }) => (
        <div data-testid="hiring">
            hiring view {canManageSchools ? 'can-manage' : 'read-only'}
            {onOpenSchools && <button type="button" onClick={onOpenSchools}>Review schools</button>}
        </div>
    ),
}))
vi.mock('../../components/admin/SchoolDirectorySection', () => ({
    default: ({ initialTab, onChanged }) => (
        <div data-testid="directory">
            directory tab {initialTab}
            <button type="button" onClick={onChanged}>changed</button>
        </div>
    ),
}))

import SchoolsPage from './SchoolsPage'

describe('SchoolsPage', () => {
    it('shows both tabs to an admin with both permissions, opening Hiring Analytics first', () => {
        render(<SchoolsPage canViewHiring canManageSchools pendingCount={3} />)
        expect(screen.getByRole('heading', { name: 'Schools' })).toBeInTheDocument()
        const hiringTab = screen.getByRole('tab', { name: /Hiring Analytics/ })
        const directoryTab = screen.getByRole('tab', { name: /Directory/ })
        expect(hiringTab).toHaveAttribute('aria-selected', 'true')
        expect(directoryTab).toHaveAttribute('aria-selected', 'false')
        expect(directoryTab).toHaveTextContent('3')
        expect(screen.getByTestId('hiring')).toHaveTextContent('can-manage')
        expect(screen.queryByTestId('directory')).toBeNull()
    })

    it('switches to the Directory tab', () => {
        render(<SchoolsPage canViewHiring canManageSchools />)
        fireEvent.click(screen.getByRole('tab', { name: /Directory/ }))
        expect(screen.getByTestId('directory')).toHaveTextContent('directory tab pending')
        expect(screen.queryByTestId('hiring')).toBeNull()
    })

    it("hiring's Review schools opens the Directory on the pending tab when schools are pending", () => {
        render(<SchoolsPage canViewHiring canManageSchools pendingCount={2} />)
        fireEvent.click(screen.getByRole('button', { name: 'Review schools' }))
        expect(screen.getByRole('tab', { name: /Directory/ })).toHaveAttribute('aria-selected', 'true')
        expect(screen.getByTestId('directory')).toHaveTextContent('directory tab pending')
    })

    it("hiring's Review schools opens Unlinked names when nothing is pending", () => {
        render(<SchoolsPage canViewHiring canManageSchools pendingCount={0} />)
        fireEvent.click(screen.getByRole('button', { name: 'Review schools' }))
        expect(screen.getByTestId('directory')).toHaveTextContent('directory tab unlinked')
    })

    it('shows only the analytics, without tabs, to an admin who can only view hiring', () => {
        render(<SchoolsPage canViewHiring canManageSchools={false} />)
        expect(screen.queryByRole('tab')).toBeNull()
        expect(screen.getByTestId('hiring')).toHaveTextContent('read-only')
        expect(screen.queryByRole('button', { name: 'Review schools' })).toBeNull()
    })

    it('shows only the directory, without tabs, to an admin who can only manage schools', () => {
        render(<SchoolsPage canViewHiring={false} canManageSchools />)
        expect(screen.queryByRole('tab')).toBeNull()
        expect(screen.getByTestId('directory')).toBeInTheDocument()
        expect(screen.queryByTestId('hiring')).toBeNull()
    })

    it('opens the view it is asked to open', () => {
        render(<SchoolsPage canViewHiring canManageSchools initialView="directory" />)
        expect(screen.getByTestId('directory')).toBeInTheDocument()
    })

    it('passes directory changes up so the pending badge refreshes', () => {
        const onChanged = vi.fn()
        render(<SchoolsPage canViewHiring={false} canManageSchools onChanged={onChanged} />)
        fireEvent.click(screen.getByRole('button', { name: 'changed' }))
        expect(onChanged).toHaveBeenCalled()
    })
})
