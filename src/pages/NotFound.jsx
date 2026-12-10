import { Link } from 'react-router-dom'
import { FileQuestion, Home, Search } from 'lucide-react'

const NotFound = () => {
    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="card w-full max-w-md text-center">
                <div className="w-16 h-16 sm:w-20 sm:h-20 bg-primary-50 rounded-full flex items-center justify-center mx-auto mb-5 sm:mb-6">
                    <FileQuestion className="w-10 h-10 text-primary-700" aria-hidden="true" />
                </div>
                <h1 className="text-5xl sm:text-6xl font-bold tracking-tight text-primary-800 mb-4">404</h1>
                <h2 className="text-xl sm:text-2xl font-semibold text-gray-900 mb-4">Page Not Found</h2>
                <p className="text-gray-600 mb-6 sm:mb-8">
                    The page you are looking for does not exist or has been moved.
                </p>
                <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-center">
                    <Link to="/" className="btn-primary">
                        <Home className="w-5 h-5" aria-hidden="true" />
                        Go Home
                    </Link>
                    <Link to="/jobs" className="btn-secondary">
                        <Search className="w-5 h-5" aria-hidden="true" />
                        Browse Jobs
                    </Link>
                </div>
            </div>
        </div>
    )
}

export default NotFound
