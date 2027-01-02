import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FIXTURE_PIN, getCatalogSummaries, getCatalogSummary, resolveCatalogEntry } from '@/lib/catalog/source'
import { exportSources } from '@/lib/export/sources'
import { buildInstallationRequest } from '@/lib/install-payload'
import { mockPackages } from '@/lib/mock-catalog'
import { buildUseCaseListing } from '@/lib/use-case-catalog/listing'

beforeEach(() => {
    vi.stubEnv('MOCK_CATALOG', '1')
})

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('the catalogue from the bundled fixtures', () => {
    it('offers every use case for install', async () => {
        const summaries = await getCatalogSummaries('usecase')

        expect(summaries.length).toBeGreaterThan(0)
        for (const summary of summaries) {
            expect(summary.deploymentRef).toEqual(FIXTURE_PIN)
            expect(buildUseCaseListing(summary).state).toBe('installable')
        }
    })

    it('gives a single entry the same pin as the list', async () => {
        const [first] = await getCatalogSummaries('usecase')

        expect((await getCatalogSummary(first.id))?.deploymentRef).toEqual(FIXTURE_PIN)
    })
})

describe('the mark of a built-in package', () => {
    const installRequest = async (id: string) => {
        const entry = await resolveCatalogEntry(id)
        if (!entry) throw new Error(`${id} is not in the catalogue`)
        return buildInstallationRequest(entry)
    }

    it('stands in front of its name in the list, on its page and in the install', async () => {
        const summaries = [...(await getCatalogSummaries('usecase')), ...(await getCatalogSummaries('datastructure'))]

        expect(summaries).toHaveLength(mockPackages.length)
        for (const { id, displayName } of summaries) {
            expect(displayName).toMatch(/^\[M\] \S/)
            expect((await getCatalogSummary(id))?.displayName).toBe(displayName)
            expect((await installRequest(id)).package.title).toBe(displayName)
        }
    })

    it('is not on the structure a structure package creates', async () => {
        const [structure] = await getCatalogSummaries('datastructure')

        expect((await installRequest(structure.id)).package.members[0].name).toBe('Luftqualitäts-Messstation')
    })

    // A shared package goes into the public catalogue, where it is a real one.
    it('is not in the name proposed for sharing its dataset', async () => {
        const [source] = exportSources(
            [{ id: 'local', name: 'Zählungen' }],
            [{ packageId: 'urn:openurbanapps:usecase:verkehrszaehlung', artifacts: [{ artifactType: 'DATA_SET', shellId: 'local' }] }],
            await getCatalogSummaries('usecase'),
        )

        expect(source.catalog?.displayName).toBe('Verkehrszählung')
    })
})
