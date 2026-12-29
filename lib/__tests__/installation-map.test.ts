import { afterEach, describe, expect, it, vi } from 'vitest'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { memberUrn } from '@/lib/export/urn'
import { loadInstallationMap } from '@/lib/installation-map'

vi.mock('@/lib/session', () => ({ getAccessToken: vi.fn(async () => 'test-token') }))
vi.mock('@/lib/catalog/source', () => ({ resolveCatalogEntry: vi.fn(async () => ENTRY) }))

/** Two datasets that serve maps, but only the second one has a layer to show. */
const MANIFEST = {
    formatVersion: 5,
    id: 'urn:stadt:usecase:luft-und-baeume',
    type: 'usecase',
    displayName: 'Luft und Bäume',
    description: 'Testpaket',
    version: '1.0.0',
    maintainer: 'Stadt',
    license: 'EUPL-1.2',
    keywords: ['test'],
    domain: 'environment',
    dataSets: [{ key: 'luft', name: 'Luft' }, { key: 'baeume', name: 'Bäume' }],
    members: [
        { kind: 'datastructure', key: 'baum' },
        { kind: 'datasink', key: 'messungen', name: 'Messungen', dataSet: 'luft' },
        { kind: 'datasink', key: 'speicher', name: 'Speicher', dataSet: 'baeume' },
        { kind: 'api', key: 'messwerte', name: 'Messwerte', dataSet: 'luft' },
        { kind: 'api', key: 'karte', name: 'Karte', dataSet: 'baeume' },
        { kind: 'layer', key: 'baeume', name: 'baeume', dataSet: 'baeume' },
    ],
    dependencies: [],
}
const FILES: Record<string, Record<string, unknown>> = {
    'baum.datastructure.json': {
        $id: 'urn:core:standard:stadt:datastructure:environment:baum:aaaaaaaaaa',
        title: 'Baum',
        type: 'object',
        properties: { id: { type: 'string' } },
    },
    'messungen.datasink.json': { connectionType: 'postgis', tables: [{ key: 'messungen', name: 'messungen', element: 'baum' }] },
    'speicher.datasink.json': { connectionType: 'postgis', tables: [{ key: 'baeume', name: 'baeume', element: 'baum' }] },
    'messwerte.api.json': { slug: 'messwerte', standard: 'OWS' },
    'karte.api.json': { slug: 'karte', standard: 'OWS' },
    'baeume.layer.json': { title: 'Alle Bäume', sinkRef: 'speicher', tableRef: 'baeume' },
}
const ENTRY = assembleCatalogEntry(MANIFEST, (file) => FILES[file])

function installed(...dataSets: { key: string; id: string; name: string }[]) {
    const artifacts = dataSets.map(({ key, id, name }) =>
        ({ artifactType: 'DATA_SET', shellId: id, name, origin: memberUrn(MANIFEST, 'dataset', key) }))
    vi.stubGlobal('fetch', vi.fn(async () =>
        new Response(JSON.stringify({ content: [{ id: 'installation', packageId: MANIFEST.id, artifacts }] }))))
}

afterEach(() => vi.unstubAllGlobals())

describe('loadInstallationMap', () => {
    it('asks the dataset that the map belongs to, which is not always the first one', async () => {
        installed({ key: 'luft', id: 'ds-luft', name: 'Luft' }, { key: 'baeume', id: 'ds-baeume', name: 'Bäume' })
        expect(await loadInstallationMap('installation')).toMatchObject({
            datasetId: 'ds-baeume',
            title: 'Bäume',
            apiSlug: 'karte',
            layerName: 'baeume',
        })
    })

    it('has no map where the dataset of the map is not part of the installation', async () => {
        installed({ key: 'luft', id: 'ds-luft', name: 'Luft' })
        expect(await loadInstallationMap('installation')).toBeNull()
    })
})
