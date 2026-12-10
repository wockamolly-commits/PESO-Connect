import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { bearerToken, isServiceKey, serverKey } from '../_shared/serverKey.ts'

/**
 * Verification Reset Edge Function
 *
 * Calls the database helper `reset_expired_verifications()` (service role only,
 * migration 202612100003), which applies the KYC renewal rules atomically
 * (Asia/Manila calendar):
 *   - KYC-verified users whose ID has expired -> unverified, KYC required;
 *   - legacy users (verified before KYC, never KYC-verified) -> unverified,
 *     KYC required, once Feb 1 of the year after their verified year begins;
 *   - KYC-verified users with a valid ID -> verified year rolled forward.
 * Homeowners and admins are never affected.
 *
 * The function is idempotent and is now SAFE TO RUN DAILY — and it should run
 * daily, because ID expiry dates and the Jan 31 legacy deadline do not fall on
 * Jan 1. All cron expressions are UTC (pg_cron does not evaluate Asia/Manila).
 * Asia/Manila is UTC+08:00 with no DST, so a few minutes after midnight PHT is:
 *
 *   5 16 * * *   (16:05 UTC daily == 00:05 PHT)
 *
 * The returned count is the number of users whose verification was removed.
 */

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = serverKey((k) => Deno.env.get(k))

Deno.serve(async (req: Request) => {
  try {
    // Only the server key (cron job / manual run by an operator). verify_jwt is
    // false in config.toml: the platform JWT check rejects the new sb_secret_
    // keys, so the token is compared here (constant time, _shared/serverKey.ts).
    const token = bearerToken(req.headers.get('Authorization'))
    if (!isServiceKey(token, (k) => Deno.env.get(k))) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

    // Call the database function that performs the reset
    const { data, error } = await supabase.rpc('reset_expired_verifications')

    if (error) {
      console.error('reset_expired_verifications RPC error:', error)
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const affectedCount = data as number
    console.log(`Verification reset complete. ${affectedCount} user(s) expired.`)

    return new Response(
      JSON.stringify({
        success: true,
        affected_count: affectedCount,
        reset_at: new Date().toISOString(),
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    )
  } catch (err) {
    console.error('Unexpected error in annual-verification-reset:', err)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    )
  }
})
