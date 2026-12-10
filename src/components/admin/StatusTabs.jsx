const StatusTabs = ({ tabs, activeTab, setActiveTab, ariaLabel = 'Filter by status' }) => {
    return (
        <div className="mb-6 max-w-full">
            <div role="tablist" aria-label={ariaLabel} className="tab-list">
                {tabs.map(tab => {
                    const selected = activeTab === tab.id
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={selected}
                            onClick={() => setActiveTab(tab.id)}
                            className="tab flex-shrink-0"
                        >
                            <tab.icon className={`w-4 h-4 ${selected ? 'text-primary-700' : 'text-gray-500'}`} aria-hidden="true" />
                            {tab.label}
                            <span className={`text-xs tabular px-1.5 py-0.5 rounded-md ${selected ? 'bg-primary-50 text-primary-800' : 'bg-white/70 text-gray-600'}`}>
                                {tab.count}
                            </span>
                        </button>
                    )
                })}
            </div>
        </div>
    )
}

export { StatusTabs }
export default StatusTabs
