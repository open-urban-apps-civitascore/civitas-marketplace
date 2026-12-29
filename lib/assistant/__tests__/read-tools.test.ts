import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/session', () => ({ getAccessToken: vi.fn(async () => 'test-token') }))

import { READ_TOOLS } from '@/lib/assistant/read-tools'
import { mockPackages } from '@/lib/mock-catalog'
import type { UseCaseManifest } from '@/lib/catalog/package-manifest'

const read = (slug: string) => {
    const id = mockPackages.map(({ manifest }) => (manifest as UseCaseManifest).id).find((candidate) => candidate.endsWith(`:${slug}`))
    return READ_TOOLS.find((tool) => tool.name === 'katalog_eintrag_lesen')!.run({ id })
}

describe('katalog_eintrag_lesen', () => {
    it('names the tables of a storage', async () => {
        expect(await read('jungbaum-bewaesserung')).toContain('“: postgis, Tabellen jungbaeume, bodenfeuchte\n')
        expect(await read('kiez-baumkataster')).toContain('“: postgis, Tabelle kiez_baeume\n')
    })

    it('names the type alone for FROST, which has no tables', async () => {
        expect(await read('luftqualitaet-sta')).toContain('“: frost\n')
    })
})
