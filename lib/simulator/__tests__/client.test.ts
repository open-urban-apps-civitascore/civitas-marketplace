import { isSqlSimulation } from '@/lib/catalog/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    fetchSample,
    isSimulatorConfigured,
    listSimulations,
    SimulatorError,
    switchSimulation,
} from '@/lib/simulator/client'
import { mockPackages } from '@/lib/mock-catalog'
import type { BundledSimulation } from '@/lib/catalog/types'

vi.mock('@/lib/session', () => ({
    getAccessToken: vi.fn(async () => 'test-access-token'),
}))

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    })
}

beforeEach(() => {
    vi.stubEnv('SIMULATOR_API_URL', 'http://sim.example:4300')
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe('simulator client', () => {
    it('is hidden entirely when no URL is configured', () => {
        vi.stubEnv('SIMULATOR_API_URL', '')
        expect(isSimulatorConfigured()).toBe(false)
    })

    it('posts a bundled fixture scenario to /sample exactly as authored', async () => {
        const traffic = mockPackages.find(
            (pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung',
        )!
        const simulation = traffic.files['zaehlstellen.simulation.json'] as unknown as BundledSimulation

        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ records: [{ counterId: 'Z-001' }] }))
        vi.stubGlobal('fetch', fetchMock)

        const records = await fetchSample(
            { intervalSeconds: simulation.intervalSeconds, fields: isSqlSimulation(simulation) ? simulation.fields : simulation.streams[0].fields },
            3,
        )

        expect(records).toEqual([{ counterId: 'Z-001' }])
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(url).toBe('http://sim.example:4300/sample')
        const body = JSON.parse(String(init.body)) as {
            count: number
            scenario: { fields: Record<string, { kind: string }> }
        }
        expect(body.count).toBe(3)
        // The wire payload carries the catalogue's generator specs verbatim —
        // the simulator's zod schema is the shared contract.
        expect(body.scenario.fields.vehicleCount.kind).toBe('dailyProfile')
        expect(body.scenario.fields.timestamp.kind).toBe('now')
    })

    it('carries the signed-in person\u2019s token on every call', async () => {
        const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({ records: [], simulations: [] }))
        vi.stubGlobal('fetch', fetchMock)

        await fetchSample({ fields: {} })
        await listSimulations()
        await switchSimulation('inst--stream', true)

        for (const [, init] of fetchMock.mock.calls as [string, RequestInit][]) {
            const headers = init.headers as Record<string, string>
            expect(headers.Authorization).toBe('Bearer test-access-token')
        }
        expect(fetchMock.mock.calls.length).toBe(3)
    })

    it('keeps the token when a caller sends headers of its own', async () => {
        const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({ records: [] }))
        vi.stubGlobal('fetch', fetchMock)

        await fetchSample({ fields: {} })

        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        const headers = init.headers as Record<string, string>
        expect(headers['Content-Type']).toBe('application/json')
        expect(headers.Authorization).toBe('Bearer test-access-token')
    })

    it('surfaces the simulator error body on a non-ok response', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'kaputt' }, 422)))
        await expect(fetchSample({ fields: {} })).rejects.toThrow('kaputt')
    })

    it('reports an unreachable simulator as a SimulatorError, not a crash', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))
        await expect(fetchSample({ fields: {} })).rejects.toBeInstanceOf(SimulatorError)
    })

    it('lists full simulation statuses and drops malformed registry rows', async () => {
        const status = {
            id: 'inst--stream',
            enabled: true,
            topic: 'openurbanapps/x',
            url: 'tcp://broker:1883',
            intervalSeconds: 10,
            createdAt: '2026-08-23T20:00:00Z',
            publishedCount: 7,
            lastPublishedAt: '2026-08-23T20:01:10Z',
            lastPayload: { value: 1 },
            lastError: null,
        }
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(jsonResponse({ simulations: [status, { broken: true }] })),
        )
        expect(await listSimulations()).toEqual([status])
    })

    it('switches a stream via switch_on/switch_off and returns the refreshed state', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(jsonResponse({ id: 'inst--stream', enabled: false }))
        vi.stubGlobal('fetch', fetchMock)

        const refreshed = await switchSimulation('inst--stream', false)

        expect(refreshed.enabled).toBe(false)
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(url).toBe('http://sim.example:4300/simulations/inst--stream/switch_off')
        expect(init.method).toBe('POST')
    })

    it('surfaces a switch failure as a SimulatorError with the server detail', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(jsonResponse({ error: 'No such simulation.' }, 404)),
        )
        await expect(switchSimulation('missing', true)).rejects.toThrow('No such simulation.')
    })
})

describe('the log line of a failed simulator call', () => {
    afterEach(() => vi.restoreAllMocks())

    it('names method, path and status, never the token', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'Broker weg' }, 502)))
        await expect(switchSimulation('inst--stream', true)).rejects.toThrow('Broker weg')
        const line = String(warn.mock.calls[0][0])
        expect(line).toMatch(/^\[simulator\] POST \/simulations\/inst--stream\/switch_on → 502 \(\d+ ms\)$/)
        expect(line).not.toContain('test-access-token')
    })
})
