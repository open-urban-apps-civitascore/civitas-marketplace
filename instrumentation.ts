import { missingSettings } from '@/lib/settings'

/**
 * Runs once when a server starts, so a missing setting shows in the log right away and not only at
 * the first sign-in. It logs and does not stop: the build runs this too, without any settings.
 */
export function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return
    const missing = missingSettings()
    if (missing.length) {
        console.error(`[settings] not set: ${missing.join(', ')} - sign-in and portal access cannot work without them`)
    }
}
