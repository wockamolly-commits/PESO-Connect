import { Component } from 'react'
import { AlertTriangle, RefreshCw, Home } from 'lucide-react'

class ErrorBoundary extends Component {
    constructor(props) {
        super(props)
        this.state = { hasError: false, error: null }
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error }
    }

    componentDidCatch(error, errorInfo) {
        console.error('ErrorBoundary caught:', error, errorInfo)
    }

    handleRetry = () => {
        this.setState({ hasError: false, error: null })
    }

    render() {
        if (this.state.hasError) {
            if (this.props.fallback) {
                return this.props.fallback({ error: this.state.error, retry: this.handleRetry })
            }

            return (
                <div className="min-h-[400px] flex items-center justify-center p-4 sm:p-8">
                    <div className="text-center w-full max-w-md">
                        <div className="w-16 h-16 bg-danger-50 rounded-2xl flex items-center justify-center mx-auto mb-5">
                            <AlertTriangle className="w-8 h-8 text-danger-600" aria-hidden="true" />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h2>
                        <p className="text-gray-600 text-sm mb-6">
                            An unexpected error occurred. Please try again or return to the home page.
                        </p>
                        {this.state.error && (
                            <p className="text-xs text-danger-800 bg-danger-50 border border-danger-200 rounded-lg p-3 mb-6 font-mono break-all">
                                {this.state.error.message}
                            </p>
                        )}
                        <div className="flex flex-wrap items-center justify-center gap-3">
                            <button
                                onClick={this.handleRetry}
                                type="button"
                                className="btn-primary"
                            >
                                <RefreshCw className="w-4 h-4" />
                                Try Again
                            </button>
                            <a
                                href="/"
                                className="btn-secondary"
                            >
                                <Home className="w-4 h-4" />
                                Home
                            </a>
                        </div>
                    </div>
                </div>
            )
        }

        return this.props.children
    }
}

export default ErrorBoundary
