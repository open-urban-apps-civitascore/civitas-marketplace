import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/session', () => ({
    requireSession: vi.fn(async () => ({ user: { name: 'Test' } })),
    getAccessToken: vi.fn(async () => 'user-token'),
}))
vi.mock('@/lib/installations', () => ({ fetchInstallation: vi.fn(async () => null) }))

import { revalidatePath } from 'next/cache'

import { startDemoData } from '@/lib/simulator-actions'

/**
 * „Demo-Daten starten“ against the fixture catalogue and a fake simulator: what
 * it says when it cannot start anything, and which pages it renews.
 */

const SIM = 'http://sim.test'
const TRAFFIC = 'urn:openurbanapps:usecase:verkehrszaehlung'
const TREES = 'urn:openurbanapps:usecase:kiez-baumkataster'

function form(fields: Record<string, string>): FormData {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
}

let puts: string[]

beforeEach(() => {
    vi.stubEnv('MOCK_CATALOG', '1')
    vi.stubEnv('SIMULATOR_API_URL', SIM)
    vi.stubEnv('DEMO_DATASOURCE_DB_DSN', '')
    puts = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') puts.push(String(input))
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

describe('startDemoData', () => {
    it('says plainly that the instance has no simulator, without a setting name', async () => {
        vi.stubEnv('SIMULATOR_API_URL', '')
        const result = await startDemoData(null, form({ installationId: 'inst-1', catalogEntryId: TRAFFIC }))
        expect(result).toEqual({ status: 'error', detail: 'Auf dieser Instanz ist kein Demo-Daten-Simulator eingerichtet.' })
    })

    it('says that a package without demo data has none, and starts nothing', async () => {
        const result = await startDemoData(null, form({ installationId: 'inst-1', catalogEntryId: TREES }))
        expect(result).toEqual({ status: 'error', detail: 'Dieses Paket bringt keine Demo-Daten mit.' })
        expect(puts).toEqual([])
    })

    it('starts the streams and renews both pages that show them', async () => {
        const result = await startDemoData(null, form({ installationId: 'inst-1', catalogEntryId: TRAFFIC }))
        expect(result.status).toBe('ok')
        expect(result.registered).toBeGreaterThan(0)
        expect(puts.every((url) => url.startsWith(`${SIM}/simulations/inst-1--`))).toBe(true)
        expect(revalidatePath).toHaveBeenCalledWith('/installed')
        expect(revalidatePath).toHaveBeenCalledWith('/(authenticated)/use-cases/[publisher]/[slug]', 'page')
    })
})
