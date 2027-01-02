import {
    isAssistantEntryId,
    isAssistantPackageId,
    loadAssistantEntry,
    loadAssistantEntryByPackageId,
} from '@/lib/assistant/store'
import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { fetchCatalogEntry } from '@/lib/catalog/bundle'
import { withMockMark } from '@/lib/catalog/mock-mark'
import {
    adoptRepoListIfNewer,
    findRepoListSummary,
    getRepoListAddons,
    getRepoListMeta,
    getRepoListOrganisations,
    getRepoListSummaries,
    repoListUrl,
} from '@/lib/catalog/repo-list'
import type {
    AddonEntry,
    CatalogEntry,
    CatalogMeta,
    CatalogSummary,
    DeploymentRef,
    Organisation,
    PackageManifest,
} from '@/lib/catalog/types'
import { mockOrganisations, mockPackages, type MockPackage } from '@/lib/mock-catalog'
import { resolveEntryPath } from '@/lib/use-case-catalog/path'

/**
 * The catalogue source switch — the only module pages and actions talk to.
 *
 * Remote mode (REPO_LIST_URL set): catalogue comes from the git-hosted
 * repo-list; package content is fetched from the artifact repos at install
 * time. Mock mode (no REPO_LIST_URL, or MOCK_CATALOG=1 forcing it): the
 * bundled fixtures serve as the catalogue — same shapes, same assembly path,
 * zero network. That keeps local dev and demos working with no configuration
 * and provides the offline fallback for demo days.
 */

function isMockCatalog(): boolean {
    if (process.env.MOCK_CATALOG === '1') return true
    return repoListUrl() === undefined
}

/**
 * The pin of every fixture. A fixture has no repo to pin, but it is
 * installable: resolveCatalogEntry assembles it from the bundled files. The
 * use-case pages offer an install only for an entry with a pin, so without
 * this one the fixtures would show no install button at all.
 */
export const FIXTURE_PIN: DeploymentRef = {
    url: 'fixtures:lib/mock-catalog',
    ref: 'fixture',
    releaseTag: null,
    path: '.',
}

/** The manifest of a fixture as the catalogue shows it: with the mark in front of its name. */
function mockManifest({ manifest }: MockPackage): PackageManifest {
    return { ...manifest, displayName: withMockMark(manifest.displayName) }
}

function mockSummary(pkg: MockPackage): CatalogSummary {
    return { ...mockManifest(pkg), deploymentRef: FIXTURE_PIN }
}

function mockSummaries(type: 'usecase' | 'datastructure'): CatalogSummary[] {
    return mockPackages
        .filter((pkg) => pkg.manifest.type === type)
        .map(mockSummary)
}

/** Serves `indexJson`, the catalogue's own index read elsewhere, if it is newer. Never in mock mode: there the fixtures are the catalogue. */
export function adoptCatalogIfNewer(indexJson: string): boolean {
    if (isMockCatalog()) return false
    try {
        return adoptRepoListIfNewer(JSON.parse(indexJson))
    } catch {
        return false
    }
}

/** Catalogue rows of one type, for the listing pages. */
export async function getCatalogSummaries(
    type: 'usecase' | 'datastructure',
): Promise<CatalogSummary[]> {
    if (isMockCatalog()) return mockSummaries(type)
    return getRepoListSummaries(type)
}

export async function getCatalogSummary(id: string): Promise<CatalogSummary | undefined> {
    if (isMockCatalog()) {
        const pkg = mockPackages.find((candidate) => candidate.manifest.id === id)
        return pkg && mockSummary(pkg)
    }
    return findRepoListSummary(id)
}

/**
 * One use case by its readable address (`/use-cases/<publisher>/<slug>`).
 *
 * Scoped to use cases on purpose: the address drops the type segment, so
 * searching both sections would let a data structure answer a use-case URL.
 * Revoked rows are already filtered out by `getCatalogSummaries`.
 */
export async function findUseCaseByPath(
    publisher: string,
    slug: string,
): Promise<CatalogSummary | undefined> {
    return resolveEntryPath(await getCatalogSummaries('usecase'), publisher, slug)
}

/**
 * Resolves a catalogue id to the full, assembled entry — mock: from the
 * fixture files; remote: fetched from the pinned artifact repo. Returns
 * undefined for unknown ids; integrity failures throw (see bundle.ts).
 */
export async function resolveCatalogEntry(id: string, options: { retryFailed?: boolean } = {}): Promise<CatalogEntry | undefined> {
    // Packages the assistant generated are in no catalogue; they wait in its store.
    if (isAssistantEntryId(id)) return loadAssistantEntry(id)
    // After the install they are looked up by their package id, the one the journal records.
    if (isAssistantPackageId(id)) return loadAssistantEntryByPackageId(id)
    if (isMockCatalog()) {
        const pkg = mockPackages.find((candidate) => candidate.manifest.id === id)
        if (!pkg) return undefined
        return assembleCatalogEntry(mockManifest(pkg), (file) => {
            const content = pkg.files[file]
            if (!content) throw new Error(`mock package ${id} has no fixture file '${file}'`)
            return content
        })
    }

    const summary = await findRepoListSummary(id)
    if (!summary) return undefined
    return (await fetchCatalogEntry(summary, options)).entry
}

/** Listable add-ons. The fixtures carry none — an empty list is honest here. */
export async function getAddons(): Promise<AddonEntry[]> {
    if (isMockCatalog()) return []
    return getRepoListAddons()
}

/** The organisations behind the entries; none in a catalogue before 4.3.0. */
export async function getOrganisations(): Promise<Organisation[]> {
    if (isMockCatalog()) return mockOrganisations
    return getRepoListOrganisations()
}

/** Freshness of the served catalogue, for the hint on the listing pages. */
export async function getCatalogMeta(): Promise<CatalogMeta> {
    if (isMockCatalog()) {
        return { version: 'fixtures', fetchedAt: new Date(), origin: 'mock', stale: false }
    }
    return getRepoListMeta()
}
