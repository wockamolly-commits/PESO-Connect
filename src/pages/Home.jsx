import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import {
    Search,
    Shield,
    ArrowRight,
    Zap,
    Building2,
    UserCheck
} from 'lucide-react'

const Home = () => {
    const { currentUser } = useAuth()

    const features = [
        {
            icon: Search,
            title: 'Smart Job Matching',
            description: 'Our AI powered system matches your skills with the perfect job opportunities in San Carlos City.'
        },
        {
            icon: UserCheck,
            title: 'Verified Workers',
            description: 'All workers and employers are verified by PESO for security and trust in every transaction.'
        },
        {
            icon: Zap,
            title: 'AI Diagnostic',
            description: 'Describe your problem and let our system find the right skilled worker for you.'
        },
        {
            icon: Shield,
            title: 'Secure Platform',
            description: 'Your data is protected with enterprise grade security and PESO oversight.'
        }
    ]

    const stats = [
        { value: '500+', label: 'Registered Workers' },
        { value: '200+', label: 'Active Jobs' },
        { value: '95%', label: 'Success Rate' },
        { value: '24/7', label: 'Support' }
    ]

    return (
        <div className="min-h-screen">
            {/* Hero Section */}
            <section className="on-dark relative overflow-hidden bg-primary-800 text-white">
                <div aria-hidden="true" className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHZpZXdCb3g9IjAgMCA2MCA2MCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBmaWxsPSJub25lIiBmaWxsLXJ1bGU9ImV2ZW5vZGQiPjxwYXRoIGQ9Ik0zNiAxOGMzLjMxNCAwIDYtMi42ODYgNi02cy0yLjY4Ni02LTYtNi02IDIuNjg2LTYgNiAyLjY4NiA2IDYgNnoiIHN0cm9rZT0icmdiYSgyNTUsMjU1LDI1NSwwLjEpIiBzdHJva2Utd2lkdGg9IjIiLz48L2c+PC9zdmc+')] opacity-10"></div>

                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-20 sm:pt-16 sm:pb-24 lg:py-24 relative">
                    <div className="grid lg:grid-cols-2 gap-10 lg:gap-12 items-center">
                        <div className="animate-fade-in">
                            <div className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-white/10 border border-white/15 rounded-full text-xs sm:text-sm mb-5 sm:mb-6">
                                <Building2 className="w-4 h-4 shrink-0" />
                                <span>San Carlos City, Negros Occidental</span>
                            </div>

                            <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-bold leading-tight mb-5 sm:mb-6">
                                Find Your Perfect
                                <span className="block text-accent-400">Job Match</span>
                            </h1>

                            <p className="text-base sm:text-lg text-primary-100 mb-6 sm:mb-8 max-w-lg">
                                Connect with verified employers and skilled workers through the official
                                Public Employment Service Office platform.
                            </p>

                            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 sm:gap-4">
                                {currentUser ? (
                                    <>
                                        <Link to="/jobs" className="btn-accent btn-lg w-full sm:w-auto">
                                            Browse Jobs <ArrowRight className="w-5 h-5" />
                                        </Link>
                                        <Link to="/dashboard" className="btn-on-dark btn-lg w-full sm:w-auto">
                                            Go to Dashboard
                                        </Link>
                                    </>
                                ) : (
                                    <>
                                        <Link to="/register" className="btn-accent btn-lg w-full sm:w-auto">
                                            Get Started <ArrowRight className="w-5 h-5" />
                                        </Link>
                                        <Link to="/jobs" className="btn-on-dark btn-lg w-full sm:w-auto">
                                            Browse Jobs
                                        </Link>
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Stats Card with Logo */}
                        <div className="animate-slide-up">
                            {/* Floating Logo */}
                            <div className="flex justify-center mb-6">
                                <img
                                    src="/peso-logo.png"
                                    alt="PESO Connect"
                                    className="w-24 h-24 sm:w-28 sm:h-28 md:w-36 md:h-36"
                                />
                            </div>

                            <div className="bg-primary-900/40 rounded-2xl p-5 sm:p-8 border border-white/15">
                                <div className="grid grid-cols-2 gap-4 sm:gap-6">
                                    {stats.map((stat, index) => (
                                        <div key={index} className="text-center">
                                            <p className="text-2xl sm:text-3xl md:text-4xl font-bold text-white mb-1 tabular">{stat.value}</p>
                                            <p className="text-primary-100 text-sm">{stat.label}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Wave Divider */}
                <div aria-hidden="true" className="absolute bottom-0 left-0 right-0">
                    <svg viewBox="0 0 1440 120" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M0 120L60 105C120 90 240 60 360 45C480 30 600 30 720 37.5C840 45 960 60 1080 67.5C1200 75 1320 75 1380 75L1440 75V120H1380C1320 120 1200 120 1080 120C960 120 840 120 720 120C600 120 480 120 360 120C240 120 120 120 60 120H0Z" fill="#f5f7fa" />
                    </svg>
                </div>
            </section>

            {/* Features Section */}
            <section className="py-12 sm:py-20">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="text-center mb-10 sm:mb-16">
                        <h2 className="section-title">Why Choose PESO Connect?</h2>
                        <p className="text-gray-600 max-w-2xl mx-auto">
                            Our platform provides a secure and efficient way to connect job seekers
                            with employers in San Carlos City.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                        {features.map((feature, index) => (
                            <div
                                key={index}
                                className="card text-center"
                            >
                                <div className="w-14 h-14 bg-primary-50 rounded-xl flex items-center justify-center mx-auto mb-4">
                                    <feature.icon className="w-7 h-7 text-primary-700" />
                                </div>
                                <h3 className="text-lg font-semibold text-gray-900 mb-2">{feature.title}</h3>
                                <p className="text-gray-600 text-sm">{feature.description}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* CTA Section */}
            <section className="pb-12 sm:pb-20">
                <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
                    <div className="card p-6 sm:p-10 lg:p-12">
                        <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-gray-900 mb-4">Ready to Get Started?</h2>
                        <p className="text-gray-600 mb-6 sm:mb-8 max-w-lg mx-auto">
                            Join thousands of verified workers and employers on PESO Connect.
                            Your next opportunity awaits.
                        </p>
                        <div className="flex flex-col sm:flex-row sm:flex-wrap justify-center gap-3 sm:gap-4">
                            <Link to="/register" className="btn-primary btn-lg w-full sm:w-auto">
                                Create Account
                            </Link>
                            <Link to="/diagnostic" className="btn-secondary btn-lg w-full sm:w-auto">
                                Find a Worker
                            </Link>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    )
}

export default Home
