/** A plain object as JSON gives it: not null, not a list. */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A full 40-character git commit id. What it points to never changes. */
export const COMMIT_SHA = /^[0-9a-f]{40}$/i
