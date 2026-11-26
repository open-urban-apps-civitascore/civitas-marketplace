/**
 * The settings without which nobody can sign in and nothing reaches the portal. The chart always
 * sets them. Every other setting switches a feature on, and that feature says what it lacks.
 * `.env.example` lists them all.
 */
export const REQUIRED_SETTINGS = [
    'KEYCLOAK_ISSUER',
    'KEYCLOAK_CLIENT_ID',
    'KEYCLOAK_CLIENT_SECRET',
    'NEXTAUTH_SECRET',
    'API_BASE_URL',
    'API_PORT',
] as const

/** The required settings that are unset or empty. */
export function missingSettings(env: Record<string, string | undefined> = process.env): string[] {
    return REQUIRED_SETTINGS.filter((name) => !env[name]?.trim())
}
