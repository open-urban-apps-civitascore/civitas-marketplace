import type { InstallResult } from '@/lib/install-actions'

/** The installed page, opened at one installation (see the installed page's modal). */
export const installationHref = (installationId: string) => `/installed?installation=${encodeURIComponent(installationId)}`

/** The installation's map page (see lib/installation-map, which the chat cannot import: it runs on the server). */
export const mapHref = (installationId: string) => `/karte/${encodeURIComponent(installationId)}`

/**
 * The assistant's answer once an install went through: a link to the
 * installation's overview, and what did not work, which in the install's
 * summary is easy to miss between the green lines (a dashboard while Superset
 * was down, demo data while the simulator was). Written by the chat, not by
 * the model: it has to arrive at once and carry the exact id, and it still
 * lands in the history, so the model knows about the install in the next turn.
 */
export function installReport(title: string, result: InstallResult, hasMap: boolean): string {
    const id = result.installationId ?? ''
    const lines = [
        `**Installiert:** „${title}“. [Übersicht der Installation öffnen ↗](${installationHref(id)}): Datensatz und Demo-Daten auf einen Blick.`,
    ]
    if (hasMap) lines.push('', `[Karte der Stationen öffnen ↗](${mapHref(id)}): Punkte erscheinen nach der Freigabe.`)
    const problems = (result.outcome?.steps ?? []).filter(({ tone }) => tone === 'warn').map(({ text }) => text)
    if (problems.length > 0) {
        lines.push('', 'Dabei hat nicht alles geklappt:', ...problems.map((problem) => `- ${problem}`))
    }
    return lines.join('\n')
}
