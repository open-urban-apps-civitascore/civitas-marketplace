import { resolveCatalogEntry } from '@/lib/catalog/source'
import { isDataStructureEntry } from '@/lib/catalog/types'
import { dataSetIdentity } from '@/lib/install-payload'
import type { DataSetLine } from '@/lib/installation-dataset'
import { readAllInstallations } from '@/lib/installation-list'
import { getAccessToken } from '@/lib/session'

/**
 * The map an installed use case publishes, for the map page: its OWS API and
 * the layer on it, taken from the package. Works for catalogue packages (the
 * Kiez-Baumkataster) and generated ones alike, since both resolve through
 * resolveCatalogEntry.
 */

export interface BoundingBox {
    minX: number
    minY: number
    maxX: number
    maxY: number
}

export interface PackageMap {
    /** The identity of the dataset that serves the map: a use case can have several. */
    dataSet: string
    apiSlug: string
    layerName: string
    layerTitle: string
    bbox: BoundingBox | null
}

export interface InstallationMap extends PackageMap {
    installationId: string
    datasetId: string
    title: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function boxOf(value: unknown): BoundingBox | null {
    if (!isRecord(value)) return null
    const { minX, minY, maxX, maxY } = value
    return [minX, minY, maxX, maxY].every((part) => typeof part === 'number')
        ? { minX: minX as number, minY: minY as number, maxX: maxX as number, maxY: maxY as number }
        : null
}

/** The package's first layer and the OWS API of its dataset; null when it has none or cannot be read. */
export async function packageMapOf(packageId: string): Promise<PackageMap | null> {
    try {
        const entry = await resolveCatalogEntry(packageId)
        if (!entry || isDataStructureEntry(entry)) return null
        const layer = entry.bundle.layers?.[0]
        const api = (entry.bundle.apis ?? []).find(
            ({ dataSet, document }) =>
                dataSet === layer?.dataSet && document.standard === 'OWS' && typeof document.slug === 'string',
        )
        if (!api || !layer) return null
        return {
            dataSet: dataSetIdentity(entry, layer.dataSet),
            apiSlug: api.document.slug as string,
            layerName: layer.name,
            layerTitle: typeof layer.document.title === 'string' ? layer.document.title : layer.name,
            bbox: boxOf(layer.document.latLonBoundingBox),
        }
    } catch {
        return null
    }
}

interface InstallationRow {
    id: string
    packageId?: string
    uninstalledAt?: string | null
    /** One line per artifact the install made; each `DATA_SET` line names a dataset. */
    artifacts?: DataSetLine[]
}

/** Null when the installation is unknown, uninstalled, or publishes no map. */
export async function loadInstallationMap(installationId: string): Promise<InstallationMap | null> {
    const list = await readAllInstallations<InstallationRow>(await getAccessToken())
    if (!list.ok) return null
    const row = list.rows.find((candidate) => candidate.id === installationId && !candidate.uninstalledAt)
    const map = row?.packageId ? await packageMapOf(row.packageId) : null
    if (!row || !map) return null
    const line = row.artifacts?.find(({ artifactType, origin }) => artifactType === 'DATA_SET' && origin === map.dataSet)
    if (!line?.shellId) return null
    return { ...map, installationId: row.id, datasetId: line.shellId, title: line.name ?? map.layerTitle }
}

/**
 * The map preview needs the gateway its images come through (see app/api/ows).
 * Without it the marketplace offers no map, rather than a page of empty tiles.
 */
export function isMapPreviewConfigured(): boolean {
    return Boolean(process.env.OWS_GATEWAY_URL)
}

/** The map page of an installation. */
export function installationMapHref(installationId: string): string {
    return `/karte/${encodeURIComponent(installationId)}`
}
