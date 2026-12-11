import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/session', () => ({
    requireSession: vi.fn(async () => ({ user: { name: 'Test' } })),
    getAccessToken: vi.fn(async () => 'user-token'),
}))
vi.mock('@/lib/catalog/source', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/catalog/source')>()),
    resolveCatalogEntry: vi.fn(),
}))
// Superset's own client has tests of its own; here only its answers matter.
vi.mock('@/lib/superset/client', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/superset/client')>()),
    supersetConfig: vi.fn(() => undefined),
    installDashboard: vi.fn(),
    removeInstallationDashboards: vi.fn(),
}))
vi.mock('@/lib/installed-dashboards', () => ({ fetchInstalledDashboards: vi.fn(async () => []) }))

import { revalidatePath } from 'next/cache'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { BundleError } from '@/lib/catalog/bundle'
import { resolveCatalogEntry } from '@/lib/catalog/source'
import { isDataStructureEntry, type CatalogEntry, type UseCaseEntry } from '@/lib/catalog/types'
import { installEntry, reimportDashboards, uninstallInstallation, type InstallResult } from '@/lib/install-actions'
import type { InstallationRequest } from '@/lib/install-payload'
import { fetchInstalledDashboards, type InstalledDashboardLink } from '@/lib/installed-dashboards'
import { mockPackages } from '@/lib/mock-catalog'
import { installDashboard, removeInstallationDashboards, supersetConfig, type SupersetConfig } from '@/lib/superset/client'

/**
 * The install action end to end against a fake portal and simulator: what it refuses before
 * anything is created, the order of its steps, and that follow-ups (release, demo data,
 * dashboards, cleanups) are remarks, never a failed install or uninstall.
 */

const PORTAL = 'http://portal.test:8080'
const SIM = 'http://sim.test'
const TRAFFIC = 'urn:openurbanapps:usecase:verkehrszaehlung'
const STRUCTURE = 'urn:core:standard:openurbanapps:datastructure:environment:airqualitystation:q7it0vhxlx'
const TREES = 'urn:openurbanapps:usecase:kiez-baumkataster'
const RECEIPT = {
    id: 'inst-1',
    dataSetId: 'ds-1',
    dataSetName: 'Verkehr Musterbach',
    artifacts: [{ artifactType: 'DATA_SET', name: 'Verkehr Musterbach' }],
}
const SUPERSET = { apiUrl: 'http://superset.test' } as unknown as SupersetConfig

function entry(id: string): CatalogEntry {
    const pkg = mockPackages.find((candidate) => candidate.manifest.id === id)!
    return assembleCatalogEntry(pkg.manifest, (file) => pkg.files[file]!)
}

function form(fields: Record<string, string>): FormData {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
}

const json = (body: unknown, status = 200, statusText = 'OK') => () =>
    new Response(JSON.stringify(body), { status, statusText, headers: { 'Content-Type': 'application/json' } })
const empty = (status: number) => () => new Response(null, { status })

/** Answers by method and address prefix; everything unanswered is a 404. Every call is recorded in order. */
let routes: [method: string, prefix: string, answer: () => Response][]
let events: string[]
let requests: { method: string; url: string; body?: unknown }[]
const on = (method: string, prefix: string, answer: () => Response) => routes.push([method, prefix, answer])
const portalCalls = () => requests.filter(({ url }) => url.startsWith(PORTAL)).map(({ method, url }) => `${method} ${url.slice(PORTAL.length)}`)
/** The install result's line about demo data. */
const demoStep = (result: InstallResult) => result.outcome?.steps.find(({ text }) => text.includes('Demo-Daten'))
const installRequest = () => requests.find(({ method, url }) => method === 'POST' && url === `${PORTAL}/v1/installations`)?.body as InstallationRequest

beforeEach(() => {
    vi.stubEnv('API_BASE_URL', 'http://portal.test')
    vi.stubEnv('API_PORT', '8080')
    vi.stubEnv('SIMULATOR_API_URL', '')
    vi.stubEnv('DEMO_DATASOURCE_BROKER_URL', '')
    vi.stubEnv('DEMO_DATASOURCE_DB_DSN', '')
    routes = []
    events = []
    requests = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        requests.push({ method, url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
        events.push(`${method} ${url}`)
        const route = routes.find(([m, prefix]) => m === method && url.startsWith(prefix))
        return route ? route[2]() : new Response('{}', { status: 404, statusText: 'Not Found' })
    }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(resolveCatalogEntry).mockImplementation(async (id) => ([TRAFFIC, STRUCTURE, TREES].includes(id) ? entry(id) : undefined))
    vi.mocked(supersetConfig).mockReturnValue(undefined)
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    vi.restoreAllMocks()
})

describe('installEntry, before anything is created', () => {
    it('refuses a use case without a datapool, and asks the platform nothing', async () => {
        const result = await installEntry(null, form({ entryId: TRAFFIC }))
        expect(result).toMatchObject({ status: 'error' })
        expect(result.detail).toContain('Kein Datenpool gewählt')
        expect(requests).toEqual([])
    })

    it('refuses a new pool whose name is too short, and takes one of exactly three characters', async () => {
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: ' ab ' }))
        expect(result).toMatchObject({ status: 'invalid' })
        expect(result.detail).toContain('mindestens 3 Zeichen')
        expect(requests).toEqual([])

        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'abc' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        expect((await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'abc' }))).status).toBe('created')
    })

    it('installs nothing when the platform refuses the new pool', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ detail: 'Keine Berechtigung' }, 403, 'Forbidden'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool' }))
        expect(result.status).toBe('error')
        expect(portalCalls()).toEqual(['POST /v1/datapools'])
    })

    it('names an entry the catalogue does not know', async () => {
        const result = await installEntry(null, form({ entryId: 'urn:unknown', datapoolId: 'pool-1' }))
        expect(result.detail).toBe('Unbekannter Katalog-Eintrag: urn:unknown')
        expect(requests).toEqual([])
    })

    it('says when the package source cannot be read', async () => {
        vi.mocked(resolveCatalogEntry).mockRejectedValue(new BundleError('GitLab antwortet nicht', 502))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1' }))
        expect(result).toMatchObject({ status: 'error', httpStatus: 502, detail: 'Paket-Quelle nicht verfügbar: GitLab antwortet nicht' })
        expect(requests).toEqual([])
    })

    it('leaves no new pool behind for a package that cannot become an install request', async () => {
        const broken = structuredClone(entry(TRAFFIC)) as UseCaseEntry
        broken.bundle.dataStructures.forEach((structure, index) => (structure.model.$id = `local-structure-${index}`))
        broken.bundle.dataSources.forEach((source, index) => (source.document.id = `local-source-${index}`))
        vi.mocked(resolveCatalogEntry).mockResolvedValue(broken)
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool' }))
        expect(result.status).toBe('error')
        expect(result.detail).toMatch(/^Paket nicht installierbar: /)
        expect(requests).toEqual([])
    })
})

describe('installEntry, the install', () => {
    it('installs into the chosen pool, as a draft unless a release was asked for', async () => {
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'existing', datapoolId: 'pool-1' }))
        expect(result).toMatchObject({ status: 'created', httpStatus: 201, installationId: 'inst-1' })
        expect(portalCalls()).toEqual(['POST /v1/installations'])
        expect(installRequest().datapoolId).toBe('pool-1')
        expect(revalidatePath).toHaveBeenCalledWith('/installed')
    })

    it('creates a new pool only once the request is valid, and installs into it', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool', datapoolId: 'pool-1' }))
        expect(portalCalls()).toEqual(['POST /v1/datapools', 'POST /v1/installations'])
        // The new pool counts, not the one the form also carried.
        expect(installRequest().datapoolId).toBe('pool-new')
        expect(result.detail).toContain('Datenpool „Musterpool“ neu angelegt')
    })

    it('removes the new pool again when the platform refuses the install', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/installations`, json({ detail: 'Paket ist schon installiert' }, 409, 'Conflict'))
        on('DELETE', `${PORTAL}/v1/datapools/pool-new`, empty(204))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool' }))
        expect(result.status).toBe('conflict')
        expect(result.detail).toBe('Paket ist schon installiert · Der dafür angelegte Datenpool „Musterpool“ wurde wieder entfernt')
        expect(portalCalls()).toEqual(['POST /v1/datapools', 'POST /v1/installations', 'DELETE /v1/datapools/pool-new'])
    })

    it('says so when a refused install leaves its new pool behind', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/installations`, json({ detail: 'Paket ist schon installiert' }, 409, 'Conflict'))
        on('DELETE', `${PORTAL}/v1/datapools/pool-new`, json({ detail: 'Pool nicht leer' }, 409, 'Conflict'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool' }))
        expect(result.detail).toContain('ist leer stehen geblieben und lässt sich im Portal löschen')
    })

    it('releases in two steps when asked, staging first', async () => {
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        on('POST', `${PORTAL}/v1/datasets/ds-1/stage`, json({}))
        on('POST', `${PORTAL}/v1/datasets/ds-1/release`, json({}))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', releaseMode: 'release' }))
        expect(portalCalls()).toEqual(['POST /v1/installations', 'POST /v1/datasets/ds-1/stage', 'POST /v1/datasets/ds-1/release'])
        expect(result.detail).toContain('Freigabe gestartet')
    })

    it('stops the release at a refused stage, and still reports the install as created', async () => {
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        on('POST', `${PORTAL}/v1/datasets/ds-1/stage`, json({ detail: 'Pipeline unvollständig' }, 409, 'Conflict'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', releaseMode: 'release' }))
        expect(result.status).toBe('created')
        expect(result.detail).toContain('Freigabe NICHT gestartet (409): Pipeline unvollständig')
        expect(portalCalls()).not.toContain('POST /v1/datasets/ds-1/release')
    })

    it('hands the success view its title, version and one step per follow-up, a refused one as a warning', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        on('POST', `${PORTAL}/v1/datasets/ds-1/stage`, json({ detail: 'Pipeline unvollständig' }, 409, 'Conflict'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool', releaseMode: 'release' }))
        expect(result.outcome).toMatchObject({ title: 'Verkehr Musterbach', version: entry(TRAFFIC).manifest.version })
        const steps = result.outcome!.steps
        expect(steps.find(({ text }) => text.includes('Musterpool'))).toMatchObject({ tone: 'success' })
        expect(steps.find(({ text }) => text.includes('Freigabe NICHT gestartet'))).toMatchObject({ tone: 'warn' })
    })

    it('installs a single data structure without a pool and never releases it', async () => {
        expect(isDataStructureEntry(entry(STRUCTURE))).toBe(true)
        on('POST', `${PORTAL}/v1/installations`, json({ id: 'inst-2', artifacts: [{ artifactType: 'DATA_STRUCTURE', name: 'Luftmessstation' }] }, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: STRUCTURE, releaseMode: 'release' }))
        expect(result).toMatchObject({ status: 'created', installationId: 'inst-2' })
        expect(portalCalls()).toEqual(['POST /v1/installations'])
    })
})

describe('installEntry, demo data and dashboards', () => {
    it('writes the demo broker into the data sources that declare it', async () => {
        vi.stubEnv('DEMO_DATASOURCE_BROKER_URL', 'tcp://demo-broker:1883')
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        const sources = installRequest().package.members.filter((member) => member.kind === 'datasource')
        expect(sources.length).toBeGreaterThan(0)
        for (const source of sources) expect(source.content.urls).toEqual(['tcp://demo-broker:1883'])
    })

    it("writes the person's own broker into them, and nothing for an install whose data comes later", async () => {
        vi.stubEnv('DEMO_DATASOURCE_BROKER_URL', 'tcp://demo-broker:1883')
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'custom', brokerUrl: ' tcp://eigener-broker:1883 ' }))
        const own = installRequest().package.members.filter((member) => member.kind === 'datasource')
        for (const source of own) expect(source.content.urls).toEqual(['tcp://eigener-broker:1883'])

        requests = []
        await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'something-else', brokerUrl: 'tcp://eigener-broker:1883' }))
        const later = installRequest().package.members.filter((member) => member.kind === 'datasource')
        const original = (entry(TRAFFIC) as UseCaseEntry).bundle.dataSources.map((source) => source.document.urls)
        expect(later.map((source) => source.content.urls)).toEqual(original)
    })

    it('starts the demo streams after the install', async () => {
        vi.stubEnv('SIMULATOR_API_URL', SIM)
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        on('PUT', `${SIM}/simulations/inst-1--`, json({}))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(demoStep(result)).toMatchObject({ tone: 'success', text: expect.stringMatching(/^Demo-Daten laufen: [1-9]\d* Datenstr(om|öme)$/) })
        expect(events.findIndex((event) => event.startsWith(`PUT ${SIM}`))).toBeGreaterThan(events.indexOf(`POST ${PORTAL}/v1/installations`))
    })

    it('installs all the same when the simulator is not set up, and says so', async () => {
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(result.status).toBe('created')
        expect(demoStep(result)).toEqual({ tone: 'warn', text: 'Demo-Daten nicht gestartet: Auf dieser Instanz ist kein Demo-Daten-Simulator eingerichtet' })
        expect(result.detail).not.toContain('SIMULATOR_API_URL')
    })

    it('reports a failing simulator as a remark, never as a failed install', async () => {
        vi.stubEnv('SIMULATOR_API_URL', SIM)
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        on('PUT', `${SIM}/simulations/`, json({ error: 'Broker nicht erreichbar' }, 502, 'Bad Gateway'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(result.status).toBe('created')
        expect(demoStep(result)).toMatchObject({ tone: 'warn', text: expect.stringMatching(/^Demo-Daten nicht gestartet: .*Broker nicht erreichbar/) })
        expect(demoStep(result)?.text).toMatch(/unter „Installiert“ erneut starten$/)
    })

    it('says plainly that a package without demo data has none, and asks the simulator nothing', async () => {
        vi.stubEnv('SIMULATOR_API_URL', SIM)
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TREES, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(result.status).toBe('created')
        expect(demoStep(result)).toEqual({ tone: 'neutral', text: 'Dieses Paket bringt keine Demo-Daten mit' })
        expect(requests.some(({ url }) => url.startsWith(SIM))).toBe(false)
    })

    it('names the missing Superset settings for a package with a dashboard', async () => {
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1' }))
        expect(result.status).toBe('created')
        expect(result.detail).toMatch(/Dashboard NICHT eingespielt: .*SUPERSET_API_URL.* nicht konfiguriert/)
        expect(installDashboard).not.toHaveBeenCalled()
    })

    it('imports the dashboard for the new dataset, and says when it shows data', async () => {
        vi.mocked(supersetConfig).mockReturnValue(SUPERSET)
        vi.mocked(installDashboard).mockResolvedValue({ title: 'Verkehr', url: 'http://superset.test/d/1' } as Awaited<ReturnType<typeof installDashboard>>)
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1' }))
        expect(result.detail).toContain('Dashboard „Verkehr“: http://superset.test/d/1 (zeigt Daten nach der Freigabe im Portal)')
        expect(installDashboard).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ installationId: 'inst-1', datasetId: 'ds-1' }), SUPERSET)
    })

    it('reports a dashboard that cannot be imported as a remark, never as a failed install', async () => {
        vi.mocked(supersetConfig).mockReturnValue(SUPERSET)
        vi.mocked(installDashboard).mockRejectedValue(new Error('Superset lehnt den Import ab'))
        on('POST', `${PORTAL}/v1/installations`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1' }))
        expect(result.status).toBe('created')
        expect(result.detail).toMatch(/Dashboard \S+ NICHT eingespielt: Superset lehnt den Import ab/)
    })
})

/** The platform's record of one active installation of the traffic package. */
function recordOf(installation: { uninstalledAt?: string | null } = {}) {
    on('GET', `${PORTAL}/v1/installations?`, json({ content: [{ id: 'inst-1', packageId: TRAFFIC, dataSetId: 'ds-1', dataSetName: 'Verkehr Musterbach', uninstalledAt: null, ...installation }], last: true }))
}

describe('uninstallInstallation', () => {
    beforeEach(() => {
        vi.stubEnv('SIMULATOR_API_URL', SIM)
        vi.mocked(supersetConfig).mockReturnValue(SUPERSET)
        vi.mocked(fetchInstalledDashboards).mockResolvedValue([{ slug: 'verkehr-inst-1' } as InstalledDashboardLink])
        vi.mocked(removeInstallationDashboards).mockImplementation(async () => {
            events.push('superset cleanup')
            return { dashboards: 1, charts: 2, datasets: 1 }
        })
        on('GET', `${SIM}/simulations`, json({ simulations: [{ id: 'inst-1--zaehler' }, { id: 'inst-2--zaehler' }] }))
        on('DELETE', `${SIM}/simulations/`, empty(204))
    })

    it('cleans up demo streams and Superset only after the platform removed the installation', async () => {
        recordOf()
        on('DELETE', `${PORTAL}/v1/installations/inst-1`, empty(204))
        const result = await uninstallInstallation(null, form({ installationId: 'inst-1' }))
        expect(result).toMatchObject({ status: 'uninstalled', httpStatus: 204 })
        expect(result.detail).toBe('Deinstalliert · Demo-Daten beendet (1 Datenstrom) · Superset: 1 Dashboard(s), 2 Chart(s), 1 Dataset(s) entfernt')
        // Only this installation's streams, and Superset for the dataset of the platform's record.
        expect(requests.filter(({ method, url }) => method === 'DELETE' && url.startsWith(SIM)).map(({ url }) => url)).toEqual([`${SIM}/simulations/inst-1--zaehler`])
        expect(removeInstallationDashboards).toHaveBeenCalledWith(SUPERSET, { dataSetId: 'ds-1', slugs: ['verkehr-inst-1'] })
        const removed = events.indexOf(`DELETE ${PORTAL}/v1/installations/inst-1`)
        expect(removed).toBeGreaterThanOrEqual(0)
        expect(events.indexOf(`GET ${SIM}/simulations`)).toBeGreaterThan(removed)
        expect(events.indexOf('superset cleanup')).toBeGreaterThan(removed)
    })

    it('touches neither Superset nor the simulator when the platform refuses the uninstall', async () => {
        recordOf()
        on('DELETE', `${PORTAL}/v1/installations/inst-1`, json({ detail: 'Datensatz ist freigegeben' }, 409, 'Conflict'))
        const result = await uninstallInstallation(null, form({ installationId: 'inst-1' }))
        expect(result).toMatchObject({ status: 'conflict', detail: 'Datensatz ist freigegeben' })
        expect(removeInstallationDashboards).not.toHaveBeenCalled()
        expect(requests.filter(({ url }) => url.startsWith(SIM))).toEqual([])
    })

    it('stays uninstalled when a cleanup fails, and names the failure', async () => {
        recordOf()
        on('DELETE', `${PORTAL}/v1/installations/inst-1`, empty(204))
        routes = routes.filter(([method, prefix]) => !(method === 'GET' && prefix === `${SIM}/simulations`))
        on('GET', `${SIM}/simulations`, json({ error: 'Simulator startet neu' }, 503, 'Service Unavailable'))
        vi.mocked(removeInstallationDashboards).mockRejectedValue(new Error('Superset antwortet nicht'))
        const result = await uninstallInstallation(null, form({ installationId: 'inst-1' }))
        expect(result.status).toBe('uninstalled')
        expect(result.detail).toContain('Demo-Daten nicht beendet: Simulator startet neu')
        expect(result.detail).toContain('Superset-Aufräumen fehlgeschlagen: Superset antwortet nicht')
    })

    it('refuses a request without an installation id, and asks nobody', async () => {
        const result = await uninstallInstallation(null, form({}))
        expect(result).toMatchObject({ status: 'error', detail: 'installationId fehlt' })
        expect(requests).toEqual([])
    })
})

describe('reimportDashboards', () => {
    beforeEach(() => vi.mocked(supersetConfig).mockReturnValue(SUPERSET))

    it('refuses an installation the platform no longer lists as active', async () => {
        recordOf({ uninstalledAt: '2026-11-20T10:00:00Z' })
        const result = await reimportDashboards(null, form({ installationId: 'inst-1' }))
        expect(result).toEqual({ status: 'error', detail: 'Keine aktive Installation mit Datensatz gefunden.' })
        expect(installDashboard).not.toHaveBeenCalled()
    })

    it("imports the package's dashboards for the dataset of the platform's record", async () => {
        recordOf()
        vi.mocked(installDashboard).mockResolvedValue({ title: 'Verkehr', url: 'http://superset.test/d/1' } as Awaited<ReturnType<typeof installDashboard>>)
        const result = await reimportDashboards(null, form({ installationId: 'inst-1', dataSetId: 'ds-from-the-form' }))
        expect(result).toEqual({ status: 'imported', detail: 'Dashboard „Verkehr“: http://superset.test/d/1' })
        expect(installDashboard).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ installationId: 'inst-1', datasetId: 'ds-1' }),
            SUPERSET,
        )
    })

    it('names the missing Superset settings, and a dashboard that failed again', async () => {
        recordOf()
        vi.mocked(supersetConfig).mockReturnValue(undefined)
        const unset = await reimportDashboards(null, form({ installationId: 'inst-1' }))
        expect(unset.status).toBe('error')
        expect(unset.detail).toMatch(/SUPERSET_API_URL.* nicht konfiguriert$/)

        vi.mocked(supersetConfig).mockReturnValue(SUPERSET)
        vi.mocked(installDashboard).mockRejectedValue(new Error('Superset lehnt den Import ab'))
        const failed = await reimportDashboards(null, form({ installationId: 'inst-1' }))
        expect(failed.status).toBe('error')
        expect(failed.detail).toMatch(/NICHT eingespielt: Superset lehnt den Import ab$/)
    })
})
