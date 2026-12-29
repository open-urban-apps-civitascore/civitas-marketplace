import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/session', () => ({ getAccessToken: vi.fn(async () => 'test-token') }))

import { READ_TOOLS } from '@/lib/assistant/read-tools'
import { mockPackages } from '@/lib/mock-catalog'
import type { UseCaseManifest } from '@/lib/catalog/package-manifest'

const run = (name: string, input: Record<string, unknown>) => READ_TOOLS.find((tool) => tool.name === name)!.run(input)

const read = (slug: string) =>
    run('katalog_eintrag_lesen', { id: mockPackages.map(({ manifest }) => (manifest as UseCaseManifest).id).find((id) => id.endsWith(`:${slug}`)) })

describe('katalog_eintrag_lesen', () => {
    it('names the tables of a storage', async () => {
        expect(await read('jungbaum-bewaesserung')).toContain('“: postgis, Tabellen jungbaeume, bodenfeuchte\n')
        expect(await read('kiez-baumkataster')).toContain('“: postgis, Tabelle kiez_baeume\n')
    })

    it('names the type alone for FROST, which has no tables', async () => {
        expect(await read('luftqualitaet-sta')).toContain('“: frost\n')
    })
})

describe('installationen_auflisten', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('names every dataset of an installation, each with its data pool and status', async () => {
        const dataSet = (shellId: string, name: string) => ({ artifactType: 'DATA_SET', shellId, name })
        const answers: Record<string, unknown> = {
            '/v1/use-cases': { content: [
                { id: 'i1', packageId: 'urn:x:usecase:beide', packageVersion: '1.0.0', artifacts: [dataSet('luft', 'Luft'), dataSet('baeume', 'Bäume')] },
                { id: 'i2', packageId: 'urn:core:standard:x:datastructure:environment:baum:aaaaaaaaaa', packageVersion: '1.0.0', artifacts: [{ artifactType: 'DATA_STRUCTURE', name: 'Baum' }] },
            ] },
            '/v1/datasets/luft': { dataSetStatus: 'READY', datapool: { id: 'p', name: 'Umwelt' } },
            '/v1/datasets/baeume': { dataSetStatus: 'AVAILABLE', datapool: { id: 'p', name: 'Umwelt' } },
        }
        vi.stubGlobal('fetch', vi.fn(async (url: string) =>
            new Response(JSON.stringify(answers[url.slice(url.indexOf('/v1/')).split('?')[0]]))))
        const lines = (await run('installationen_auflisten', {})).split('\n')
        expect(lines[1]).toBe('- Paket urn:x:usecase:beide v1.0.0: Datensatz „Luft“ (Datenpool „Umwelt“, Status READY), Datensatz „Bäume“ (Datenpool „Umwelt“, Status AVAILABLE) (2× DATA_SET)')
        expect(lines[2]).toBe('- Paket urn:core:standard:x:datastructure:environment:baum:aaaaaaaaaa v1.0.0: kein Datensatz (1× DATA_STRUCTURE)')
    })
})
