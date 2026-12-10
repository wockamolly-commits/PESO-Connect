const StatusTabs = ({ tabs, activeTab, setActiveTab }) => {
    return (
        <div className="-mx-4 px-4 sm:mx-0 sm:px-0 mb-6 overflow-x-auto">
            <div className="flex items-center gap-2 flex-nowrap sm:flex-wrap w-max sm:w-auto">
                {tabs.map(tab => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex items-center gap-2 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-xl text-sm font-medium border whitespace-nowrap flex-shrink-0 transition-all ${activeTab === tab.id
                                ? tab.activeClass
                                : 'border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                            }`}
                    >
                        <tab.icon className="w-4 h-4" />
                        {tab.label}
                        <span className={`text-xs px-1.5 py-0.5 rounded-md ${activeTab === tab.id ? 'bg-white/10' : 'bg-slate-800'
                            }`}>{tab.count}</span>
                    </button>
                ))}
            </div>
        </div>
    )
}

export { StatusTabs }
export default StatusTabs
