/**
 * Canonical form of a school name used for duplicate detection.
 *
 * Mirrors public.school_name_norm(text) in
 * supabase/migrations/202612090002_school_directory.sql and the TS copy in
 * supabase/functions/_shared/schoolName.ts. Keep all three identical:
 * NFC-normalize, lowercase, "&" -> "and", every run of characters that are not
 * Unicode letters or digits -> one space, trim. Accented letters (n-tilde) are
 * kept.
 */
export function normalizeSchoolName(name) {
    return String(name ?? '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
}
