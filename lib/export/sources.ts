import { withoutMockMark } from '@/lib/catalog/mock-mark'
import type { CatalogSummary } from '@/lib/catalog/types'
import type { DatasetListing } from '@/lib/export/portal-reader'
import { exportMetadataSchema, type ExportMetadata } from '@/lib/export/metadata'
import { parseCoreUrn } from '@/lib/export/urn'
import type { DataSetLine } from '@/lib/installation-dataset'

export interface ExportInstallation {
    /** One line per artifact the install made; each `DATA_SET` line names a dataset. */
    artifacts?: DataSetLine[]
    /** The id of the installed package: the catalogue id of the entry it came from. */
    packageId?: string
    packageVersion?: string
    uninstalledAt?: string | null
}
export interface ExportSource extends DatasetListing {
    catalog?: { id: string; displayName: string; description: string; version: string; maintainer: string; maintainerOrg?: string; license: string; keywords: string[]; metadata: ExportMetadata }
    /** The package the one active installation made this dataset from, also once its catalogue entry is gone. */
    installedFrom?: string
    /** The subject area of that package, which its next version keeps. */
    domain?: string
    notice?: string
    /**
     * Whether an active installation made this dataset: installed from the
     * catalogue, or made here. Unknown (undefined) when the installations could
     * not be read - then every dataset would look made here.
     */
    installed?: boolean
}
/**
 * Only readable local datasets become choices. Names are never used as provenance.
 *
 * What is prefilled, and what deliberately is not. An installed use case's
 * catalogue row describes the PACKAGE (name, description, licence, keywords,
 * subject areas) and also somebody else's DEPLOYMENT of it — who operates it,
 * what it cost them, who to contact there, screenshots of their dashboard.
 *
 * Only the first group is carried over; the second is simply left empty. No
 * notice asks the author to correct it, because there is nothing to correct —
 * prefilling it and then warning about it would put another municipality's
 * operator, cost bands, funding line and named contact into a form whose output
 * is a public, git-mirrored catalogue row, and a warning read once at selection
 * is not consent from the people named in it. Decision D12's line: supplied is
 * not copied.
 */
export function exportSources(datasets: DatasetListing[], installations: ExportInstallation[] | undefined, catalog: CatalogSummary[]): ExportSource[] {
    return datasets.map((dataset) => {
        const lineIn = (row: ExportInstallation) => row.artifacts?.find((line) => line.artifactType === 'DATA_SET' && line.shellId === dataset.id)
        const matches = (installations ?? []).filter((row) => !row.uninstalledAt && row.packageId && lineIn(row))
        const known = installations ? { installed: matches.length > 0 } : {}
        const ids = new Set(matches.map((row) => row.packageId))
        if (ids.size > 1) return { ...dataset, ...known, notice: 'Mehrere Katalogzuordnungen: bitte die Angaben selbst ergänzen.' }
        // The dataset's identity in the package says the subject area, also without the catalogue entry.
        const domain = matches.map((row) => parseCoreUrn(lineIn(row)?.origin)?.domain).find(Boolean)
        const from = ids.size === 1 ? { installedFrom: [...ids][0] as string, ...(domain ? { domain } : {}) } : {}
        const entry = catalog.find((row) => ids.has(row.id) && !row.revoked)
        if (!entry) return { ...dataset, ...known, ...from, ...(matches.length ? { notice: 'Der ursprüngliche Katalogeintrag ist nicht verfügbar.' } : {}) }
        const { id, displayName, description, version, maintainer, maintainerOrg, license, keywords, themes } = entry
        return { ...dataset, ...known, ...from, catalog: { id, displayName: withoutMockMark(displayName), description, version, maintainer, ...(maintainerOrg ? { maintainerOrg } : {}), license, keywords,
            // `contact`, `media` and `implementation` are the previous operator's
            // own account of their deployment and start empty — see above.
            metadata: exportMetadataSchema.parse({ themes }),
        }, notice: 'Paketangaben aus dem Katalog vorbelegt.' }
    })
}
