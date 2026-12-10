import { createClient } from '@supabase/supabase-js'

// 'same-origin' (local dev only): reach Supabase through the Vite dev-server
// proxy at this page's own address, e.g. when testing on a phone via a tunnel.
const configuredUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseUrl = configuredUrl === 'same-origin' && typeof window !== 'undefined'
    ? window.location.origin
    : configuredUrl
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
        'Missing Supabase environment variables. ' +
        'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.'
    )
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
