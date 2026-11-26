import { portalListAll, type PortalList } from '@/lib/portal/client'

export type InstallationList<Row> = PortalList<Row>

/**
 * Reads the installations of this instance (`GET /v1/installations`) completely.
 *
 * An instance collects rows quickly, because an uninstalled installation stays in the record, so
 * one page would hide the older ones. The catalogue badge and the page "Installiert" both read
 * through here, so that they cannot disagree about what is installed.
 */
export async function readAllInstallations<Row>(accessToken: string): Promise<InstallationList<Row>> {
    return portalListAll<Row>(accessToken, '/v1/installations')
}

/**
 * Active installations and the history, each in the order the platform gave
 * (newest first). An uninstalled installation is history: its lines say what it
 * created, not what exists.
 */
export function partitionInstallations<Row extends { uninstalledAt?: string | null }>(
    rows: Row[],
): { active: Row[]; history: Row[] } {
    return {
        active: rows.filter((row) => !row.uninstalledAt),
        history: rows.filter((row) => Boolean(row.uninstalledAt)),
    }
}

/**
 * The active installation of one package, or null. There is at most one: a
 * package installs once per instance, and an uninstalled installation is
 * history. The package id is the catalogue id of the entry.
 */
export function activeInstallationOf<
    Row extends { packageId?: string; uninstalledAt?: string | null },
>(rows: Row[], packageId: string): Row | null {
    return rows.find((row) => row.packageId === packageId && !row.uninstalledAt) ?? null
}

/**
 * The name an installation goes by on the page "Installiert" and in its
 * overview. A use case installs a dataset, and the dataset names it. A data
 * structure installs none, but its package holds the structure alone, so the
 * one artifact names it. The package id comes after that, and the record's own
 * id last, so the heading is never empty.
 */
export function installationTitle(row: {
    id: string
    packageId?: string
    dataSetName?: string
    artifacts?: { name?: string }[]
}): string {
    const artifacts = row.artifacts ?? []
    const onlyArtifactName = artifacts.length === 1 ? artifacts[0].name : undefined
    return row.dataSetName || onlyArtifactName || row.packageId || row.id
}

/**
 * Whether the platform recorded what the install did with each artifact:
 * created it, or reused one that was already there. Where it records nothing,
 * the page "Installiert" leaves the column out instead of showing it empty.
 */
export function recordsArtifactActions(artifacts: { action?: string | null }[]): boolean {
    return artifacts.some((artifact) => Boolean(artifact.action))
}
