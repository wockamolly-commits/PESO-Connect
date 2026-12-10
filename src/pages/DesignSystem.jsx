import { useEffect, useRef, useState } from 'react'
import {
  Briefcase,
  Calendar,
  Check,
  Download,
  Edit3,
  Loader2,
  LogOut,
  Mail,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Trash2,
  User,
  AlertCircle,
  CheckCircle2,
  Info,
  AlertTriangle,
} from 'lucide-react'
import Select from '../components/common/Select'
import Modal from '../components/common/Modal'
import { Tooltip } from '../components/forms/Tooltip'

/*
 * Dev-only gallery of the design system (route: /dev/design-system).
 * Every control in every state, for visual checks without logging in.
 */

const JOB_TYPES = [
  { value: '', label: 'All types' },
  { value: 'full-time', label: 'Full-time' },
  { value: 'part-time', label: 'Part-time' },
  { value: 'contract', label: 'Contract', description: 'Fixed term, renewable' },
  { value: 'internship', label: 'Internship' },
]

function Section({ title, children }) {
  return (
    <section className="py-8 border-t border-gray-200 first:border-t-0">
      <h2 className="text-base font-semibold text-gray-900 mb-5">{title}</h2>
      {children}
    </section>
  )
}

function Row({ children, className = '' }) {
  return <div className={`flex flex-wrap items-center gap-3 ${className}`}>{children}</div>
}

export default function DesignSystem() {
  const [jobType, setJobType] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [modalType, setModalType] = useState('full-time')
  const [menuOpen, setMenuOpen] = useState(false)
  const [tab, setTab] = useState('pending')
  const [chips, setChips] = useState({ remote: true, urgent: false, nearby: false })
  const [notify, setNotify] = useState(true)
  const indeterminateRef = useRef(null)

  useEffect(() => {
    if (indeterminateRef.current) indeterminateRef.current.indeterminate = true
  }, [])

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <header className="mb-4">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">PESO Connect components</h1>
        <p className="mt-2 text-gray-600 max-w-prose">
          Every control and state in the shared system. Classes live in <code className="text-sm">src/index.css</code>;
          components in <code className="text-sm">src/components/common</code>.
        </p>
      </header>

      <Section title="Buttons">
        <Row>
          <button className="btn-primary">
            <Plus className="w-4 h-4" /> Post a job
          </button>
          <button className="btn-secondary">Cancel</button>
          <button className="btn-ghost">View details</button>
          <button className="btn-danger">
            <Trash2 className="w-4 h-4" /> Delete
          </button>
          <button className="btn-danger-soft">Reject</button>
          <button className="btn-success">
            <Check className="w-4 h-4" /> Approve
          </button>
          <button className="btn-accent">Featured</button>
        </Row>
        <Row className="mt-4">
          <button className="btn-primary btn-sm">Small</button>
          <button className="btn-secondary btn-sm">
            <Download className="w-4 h-4" /> Export
          </button>
          <button className="btn-primary btn-lg">Large action</button>
          <button className="btn-primary" disabled>
            Disabled
          </button>
          <button className="btn-primary" disabled aria-busy="true">
            <Loader2 className="w-4 h-4 animate-spin" /> Saving…
          </button>
          <button className="btn-secondary" disabled>
            Disabled
          </button>
        </Row>
        <Row className="mt-4">
          <button className="btn-icon" aria-label="Edit">
            <Edit3 className="w-[1.125rem] h-[1.125rem]" />
          </button>
          <button className="btn-icon" aria-label="Settings">
            <Settings className="w-[1.125rem] h-[1.125rem]" />
          </button>
          <button className="btn-icon-sm" aria-label="More">
            <MoreHorizontal className="w-4 h-4" />
          </button>
          <span className="text-gray-700">
            Inline <a href="#links" className="link">text link</a> in a sentence.
          </span>
        </Row>
      </Section>

      <Section title="Text fields">
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="ds-name" className="label">
              Full name
            </label>
            <input id="ds-name" className="input-field" placeholder="Juan Dela Cruz" />
            <p className="field-hint">As it appears on your government ID.</p>
          </div>
          <div>
            <label htmlFor="ds-email" className="label">
              Email address
            </label>
            <div className="input-group">
              <Mail className="input-icon" />
              <input id="ds-email" type="email" className="input-field pl-10" placeholder="you@example.com" />
            </div>
          </div>
          <div>
            <label htmlFor="ds-phone" className="label">
              Mobile number
            </label>
            <input id="ds-phone" className="input-field" defaultValue="0917 12" aria-invalid="true" aria-describedby="ds-phone-error" />
            <p id="ds-phone-error" className="field-error">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> Enter an 11-digit number, e.g. 0917 123 4567.
            </p>
          </div>
          <div>
            <label htmlFor="ds-disabled" className="label">
              Employer ID <span className="label-optional">(assigned)</span>
            </label>
            <input id="ds-disabled" className="input-field" value="EMP-2026-0142" disabled readOnly />
          </div>
          <div>
            <label htmlFor="ds-search" className="label">
              Search
            </label>
            <div className="input-group">
              <Search className="input-icon" />
              <input id="ds-search" type="search" className="input-field pl-10" placeholder="Search jobs, skills or employers" />
            </div>
          </div>
          <div>
            <label htmlFor="ds-salary" className="label">
              Monthly salary (₱)
            </label>
            <input id="ds-salary" type="number" className="input-field" placeholder="15000" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ds-bio" className="label">
              About the role
              <Tooltip text="Describe daily tasks, schedule and who the worker reports to." />
            </label>
            <textarea id="ds-bio" className="input-field" placeholder="What will this person do day to day?" />
          </div>
        </div>
      </Section>

      <Section title="Dropdowns and dates">
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="ds-type" className="label">
              Job type
            </label>
            <Select id="ds-type" options={JOB_TYPES} value={jobType} onChange={setJobType} placeholder="All types" icon={Briefcase} />
          </div>
          <div>
            <label htmlFor="ds-type-invalid" className="label">
              Employment status
            </label>
            <Select id="ds-type-invalid" options={JOB_TYPES.slice(1)} value="" onChange={() => {}} placeholder="Choose one" invalid />
            <p className="field-error">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> Choose your employment status.
            </p>
          </div>
          <div>
            <label htmlFor="ds-native" className="label">
              Native select (fallback)
            </label>
            <select id="ds-native" className="input-select" defaultValue="">
              <option value="">Any barangay</option>
              <option>Barangay I</option>
              <option>Barangay II</option>
            </select>
          </div>
          <div>
            <span className="label" id="ds-sm-label">
              Small (toolbar)
            </span>
            <Select ariaLabelledBy="ds-sm-label" size="sm" options={JOB_TYPES} value={jobType} onChange={setJobType} placeholder="All types" />
          </div>
          <div>
            <label htmlFor="ds-date" className="label">
              Date of birth
            </label>
            <input id="ds-date" type="date" className="input-field" />
          </div>
          <div>
            <label htmlFor="ds-datetime" className="label">
              Job fair starts
            </label>
            <input id="ds-datetime" type="datetime-local" className="input-field" defaultValue="2026-12-15T09:00" />
          </div>
          <div>
            <label htmlFor="ds-disabled-select" className="label">
              Disabled
            </label>
            <Select id="ds-disabled-select" options={JOB_TYPES} value="contract" onChange={() => {}} disabled />
          </div>
          <div>
            <label htmlFor="ds-file" className="label">
              Resume (PDF)
            </label>
            <input id="ds-file" type="file" accept="application/pdf" className="file-input" />
          </div>
        </div>
      </Section>

      <Section title="Checkboxes, radios and switches">
        <div className="grid gap-8 sm:grid-cols-3">
          <fieldset>
            <legend className="label">Skills</legend>
            <label className="choice">
              <input type="checkbox" className="checkbox" defaultChecked /> Carpentry
            </label>
            <label className="choice">
              <input type="checkbox" className="checkbox" /> Electrical wiring
            </label>
            <label className="choice">
              <input ref={indeterminateRef} type="checkbox" className="checkbox" /> All trades (some)
            </label>
            <label className="choice">
              <input type="checkbox" className="checkbox" disabled /> Welding (unavailable)
            </label>
          </fieldset>
          <fieldset>
            <legend className="label">Sex</legend>
            <label className="choice">
              <input type="radio" name="ds-sex" className="radio" defaultChecked /> Female
            </label>
            <label className="choice">
              <input type="radio" name="ds-sex" className="radio" /> Male
            </label>
            <label className="choice">
              <input type="radio" name="ds-sex" className="radio" disabled /> Disabled
            </label>
          </fieldset>
          <fieldset>
            <legend className="label">Notifications</legend>
            <label className="choice justify-between">
              Email me new matches
              <input type="checkbox" role="switch" className="switch" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            </label>
            <label className="choice justify-between">
              SMS reminders
              <input type="checkbox" role="switch" className="switch" />
            </label>
            <label className="choice justify-between">
              Disabled
              <input type="checkbox" role="switch" className="switch" disabled defaultChecked />
            </label>
          </fieldset>
        </div>
        <div className="grid gap-3 sm:grid-cols-3 mt-6">
          {['Jobseeker', 'Employer', 'Homeowner'].map((role, i) => (
            <label key={role} className="choice-card">
              <input type="radio" name="ds-role" className="radio" defaultChecked={i === 0} />
              <span>
                <span className="block font-semibold text-gray-900">{role}</span>
                <span className="block text-sm text-gray-600 mt-0.5">
                  {i === 0 ? 'Find work and apply' : i === 1 ? 'Post jobs and hire' : 'Hire for home services'}
                </span>
              </span>
            </label>
          ))}
        </div>
      </Section>

      <Section title="Tabs, chips and badges">
        <div role="tablist" aria-label="Verification status" className="tab-list">
          {['pending', 'approved', 'rejected'].map((key) => (
            <button key={key} role="tab" aria-selected={tab === key} className="tab capitalize" onClick={() => setTab(key)}>
              {key}
              <span className="text-xs text-gray-500 tabular">{key === 'pending' ? 12 : key === 'approved' ? 248 : 9}</span>
            </button>
          ))}
        </div>
        <Row className="mt-4">
          {Object.entries(chips).map(([key, on]) => (
            <button key={key} className="chip capitalize" aria-pressed={on} onClick={() => setChips({ ...chips, [key]: !on })}>
              {on && <Check className="w-3.5 h-3.5" />}
              {key}
            </button>
          ))}
        </Row>
        <Row className="mt-4">
          <span className="badge badge-success">Verified</span>
          <span className="badge badge-warning">Pending review</span>
          <span className="badge badge-error">Rejected</span>
          <span className="badge badge-info">New</span>
          <span className="badge badge-neutral">Draft</span>
        </Row>
      </Section>

      <Section title="Alerts">
        <div className="grid gap-3">
          <div className="alert-error" role="alert">
            <AlertCircle className="w-5 h-5 shrink-0" /> Your ID photo is blurry. Retake it in good light.
          </div>
          <div className="alert-success">
            <CheckCircle2 className="w-5 h-5 shrink-0" /> Application sent to Hacienda Sugar Co.
          </div>
          <div className="alert-warning">
            <AlertTriangle className="w-5 h-5 shrink-0" /> Verify your identity by January 31 to keep posting jobs.
          </div>
          <div className="alert-info">
            <Info className="w-5 h-5 shrink-0" /> Job fair registration opens on December 15.
          </div>
        </div>
      </Section>

      <Section title="Menus, cards and dialogs">
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="relative">
            <button className="btn-secondary" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
              <User className="w-4 h-4" /> Account
            </button>
            {menuOpen && (
              <div role="menu" className="menu-panel absolute left-0 top-full mt-2 w-56 z-dropdown">
                <button role="menuitem" className="menu-item">
                  <User className="w-4 h-4 text-gray-500" /> Profile
                </button>
                <button role="menuitem" className="menu-item">
                  <Settings className="w-4 h-4 text-gray-500" /> Settings
                </button>
                <div className="menu-separator" />
                <button role="menuitem" className="menu-item-danger">
                  <LogOut className="w-4 h-4" /> Sign out
                </button>
              </div>
            )}
          </div>
          <div className="card card-hover">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-gray-900">Sugarcane field supervisor</h3>
                <p className="text-sm text-gray-600 mt-1">Hacienda Sugar Co. · San Carlos City</p>
              </div>
              <span className="badge badge-success">Open</span>
            </div>
            <p className="mt-3 text-sm text-gray-700 flex items-center gap-1.5 tabular">
              <Calendar className="w-4 h-4 text-gray-500" /> Closes Dec 30, 2026
            </p>
          </div>
        </div>
        <Row className="mt-6">
          <button className="btn-primary" onClick={() => setModalOpen(true)}>
            Open dialog
          </button>
        </Row>
      </Section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Invite an employer"
        description="They get an email with a link to finish registration."
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={() => setModalOpen(false)}>
              Send invite
            </button>
          </>
        }
      >
        <div className="grid gap-4">
          <div>
            <label htmlFor="ds-m-email" className="label">
              Email address
            </label>
            <input id="ds-m-email" type="email" className="input-field" placeholder="hr@company.ph" />
          </div>
          <div>
            <label htmlFor="ds-m-type" className="label">
              Hiring for
            </label>
            <Select id="ds-m-type" options={JOB_TYPES.slice(1)} value={modalType} onChange={setModalType} />
          </div>
          <label className="choice">
            <input type="checkbox" className="checkbox" defaultChecked /> Send a copy to the PESO office
          </label>
        </div>
      </Modal>
    </div>
  )
}
