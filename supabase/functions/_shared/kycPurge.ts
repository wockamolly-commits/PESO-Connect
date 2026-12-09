// Pure purge loop for kyc-purge-images (no Deno or Supabase imports, so Vitest
// can run it). The Edge Function supplies the storage / database operations.

export interface PurgeCandidate {
  id: string
  user_id: string
  purge_attempts?: number | null
}

export interface PurgeOps {
  /** Files directly inside `{user_id}/{submission_id}`; throws on failure. */
  list(folder: string): Promise<string[]>
  /** Deletes the given object paths; throws on failure. */
  remove(paths: string[]): Promise<void>
  /** Stamps images_purged_at; throws on failure. */
  markPurged(id: string): Promise<void>
  /** Records a failed attempt (purge_failed_at = now, purge_attempts + 1). */
  markFailed(row: PurgeCandidate): Promise<void>
}

export interface PurgeResult {
  purged: number
  failed: number
}

/**
 * Removes the images of every candidate and stamps it. Only
 * `{user_id}/{submission_id}/` is touched (never `{user_id}/legacy/`). A
 * candidate that fails is stamped as failed (best effort) and the loop goes
 * on, so one broken row never blocks the rest; the database puts failed rows
 * at the back of the next run's queue.
 */
export async function purgeKycImages(candidates: PurgeCandidate[], ops: PurgeOps): Promise<PurgeResult> {
  let purged = 0
  let failed = 0
  for (const row of candidates) {
    const folder = `${row.user_id}/${row.id}`
    try {
      const names = await ops.list(folder)
      const paths = names.filter(Boolean).map((name) => `${folder}/${name}`)
      if (paths.length > 0) await ops.remove(paths)
      await ops.markPurged(row.id)
      purged++
    } catch {
      failed++
      try {
        await ops.markFailed(row)
      } catch {
        // the row stays at its place in the queue; retried next run
      }
    }
  }
  return { purged, failed }
}
