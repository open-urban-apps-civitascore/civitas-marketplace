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
// Reading the dashboards back has tests of its own; here only its answer matters.
vi.mock('@/lib/installed-dashboards', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/installed-dashboards')>()),
    fetchInstalledDashboards: vi.fn(async () => []),
}))
// The switch keeps its real value, except in the tests that turn it on.
const platform = vi.hoisted((): { importsDashboards?: boolean } => ({}))
vi.mock('@/lib/catalog/types', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/lib/catalog/types')>()
    return {
        ...original,
        get PLATFORM_IMPORTS_DASHBOARDS() {
            return platform.importsDashboards ?? original.PLATFORM_IMPORTS_DASHBOARDS
        },
    }
})

import { revalidatePath } from 'next/cache'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { BundleError } from '@/lib/catalog/bundle'
import { resolveCatalogEntry } from '@/lib/catalog/source'
import { isDataStructureEntry, type CatalogEntry, type UseCaseEntry } from '@/lib/catalog/types'
import { installEntry, uninstallInstallation, type InstallResult } from '@/lib/install-actions'
import { dataSetIdentity, type InstallationRequest } from '@/lib/install-payload'
import { fetchInstalledDashboards } from '@/lib/installed-dashboards'
import { mockPackages } from '@/lib/mock-catalog'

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
    artifacts: [{ artifactType: 'DATA_SET', name: 'Verkehr Musterbach', shellId: 'ds-1', origin: '' }],
}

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
const installRequest = () => requests.find(({ method, url }) => method === 'POST' && url === `${PORTAL}/v1/use-cases`)?.body as InstallationRequest

/** The platform takes the package's dashboard, and the dataset is provisioned at once when released. */
function platformTakesAll() {
    let dataSetStatus = 'DRAFT'
    on('POST', `${PORTAL}/v1/datasets/ds-1/visualizations`, json({ id: 'dash-1' }, 201, 'Created'))
    on('GET', `${PORTAL}/v1/datasets/ds-1`, () => json({ dataSetStatus, pendingSagaType: null, provisioned: dataSetStatus === 'AVAILABLE' })())
    on('POST', `${PORTAL}/v1/datasets/ds-1/stage`, () => {
        dataSetStatus = 'READY'
        return json({})()
    })
    on('POST', `${PORTAL}/v1/datasets/ds-1/release`, () => {
        dataSetStatus = 'AVAILABLE'
        return json({})()
    })
}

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
    // The line of the dataset names its origin, so a dashboard finds the dataset it belongs to.
    const traffic = entry(TRAFFIC) as UseCaseEntry
    RECEIPT.artifacts[0].origin = dataSetIdentity(traffic, traffic.bundle.dataSets[0].key)
})

afterEach(() => {
    platform.importsDashboards = undefined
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
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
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

    it('leaves no new pool behind for a package that does not hang together', async () => {
        vi.mocked(resolveCatalogEntry).mockRejectedValue(new BundleError("member 'x' names no dataset", 422))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool' }))
        expect(result.status).toBe('error')
        expect(result.detail).toMatch(/^Paket-Quelle nicht verfügbar: /)
        expect(requests).toEqual([])
    })
})

describe('installEntry, the install', () => {
    it('installs into the chosen pool, as a draft unless a release was asked for', async () => {
        platform.importsDashboards = true
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        platformTakesAll()
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'existing', datapoolId: 'pool-1' }))
        expect(result).toMatchObject({ status: 'created', httpStatus: 201, installationId: 'inst-1' })
        expect(portalCalls()).toEqual(['POST /v1/use-cases', 'POST /v1/datasets/ds-1/visualizations'])
        expect(installRequest().datapoolId).toBe('pool-1')
        expect(revalidatePath).toHaveBeenCalledWith('/installed')
    })

    it('creates a new pool only once the request is valid, and installs into it', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool', datapoolId: 'pool-1' }))
        expect(portalCalls().slice(0, 2)).toEqual(['POST /v1/datapools', 'POST /v1/use-cases'])
        // The new pool counts, not the one the form also carried.
        expect(installRequest().datapoolId).toBe('pool-new')
        expect(result.detail).toContain('Datenpool „Musterpool“ neu angelegt')
    })

    it('removes the new pool again when the platform refuses the install', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/use-cases`, json({ detail: 'Paket ist schon installiert' }, 409, 'Conflict'))
        on('DELETE', `${PORTAL}/v1/datapools/pool-new`, empty(204))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool' }))
        expect(result.status).toBe('conflict')
        expect(result.detail).toBe('Paket ist schon installiert · Der dafür angelegte Datenpool „Musterpool“ wurde wieder entfernt')
        expect(portalCalls()).toEqual(['POST /v1/datapools', 'POST /v1/use-cases', 'DELETE /v1/datapools/pool-new'])
    })

    it('says so when a refused install leaves its new pool behind', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/use-cases`, json({ detail: 'Paket ist schon installiert' }, 409, 'Conflict'))
        on('DELETE', `${PORTAL}/v1/datapools/pool-new`, json({ detail: 'Pool nicht leer' }, 409, 'Conflict'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool' }))
        expect(result.detail).toContain('ist leer stehen geblieben und lässt sich im Portal löschen')
    })

    it('releases in two steps when asked, staging first', async () => {
        platform.importsDashboards = true
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        platformTakesAll()
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', releaseMode: 'release' }))
        // The dashboard first: the release saga reads it. The last read is the end of the saga.
        expect(portalCalls()).toEqual([
            'POST /v1/use-cases',
            'POST /v1/datasets/ds-1/visualizations',
            'GET /v1/datasets/ds-1',
            'POST /v1/datasets/ds-1/stage',
            'POST /v1/datasets/ds-1/release',
            'GET /v1/datasets/ds-1',
        ])
        expect(result.detail).toContain('Freigabe von „Verkehr Musterbach“ abgeschlossen')
    })

    it('stops the release at a refused stage, and still reports the install as created', async () => {
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        on('POST', `${PORTAL}/v1/datasets/ds-1/stage`, json({ detail: 'Pipeline unvollständig' }, 409, 'Conflict'))
        platformTakesAll()
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', releaseMode: 'release' }))
        expect(result.status).toBe('created')
        expect(result.detail).toContain('Freigabe von „Verkehr Musterbach“ NICHT gestartet (409): Pipeline unvollständig')
        expect(portalCalls()).not.toContain('POST /v1/datasets/ds-1/release')
    })

    it('hands the success view its title, version and one step per follow-up, a refused one as a warning', async () => {
        on('POST', `${PORTAL}/v1/datapools`, json({ id: 'pool-new', name: 'Musterpool' }, 201, 'Created'))
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        on('POST', `${PORTAL}/v1/datasets/ds-1/stage`, json({ detail: 'Pipeline unvollständig' }, 409, 'Conflict'))
        platformTakesAll()
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolMode: 'new', newDatapoolName: 'Musterpool', releaseMode: 'release' }))
        expect(result.outcome).toMatchObject({ title: 'Verkehr Musterbach', version: entry(TRAFFIC).manifest.version })
        const steps = result.outcome!.steps
        expect(steps.find(({ text }) => text.includes('Musterpool'))).toMatchObject({ tone: 'success' })
        expect(steps.find(({ text }) => text.includes('NICHT gestartet'))).toMatchObject({ tone: 'warn' })
    })

    it('installs a single data structure without a pool and never releases it', async () => {
        expect(isDataStructureEntry(entry(STRUCTURE))).toBe(true)
        on('POST', `${PORTAL}/v1/use-cases`, json({ id: 'inst-2', artifacts: [{ artifactType: 'DATA_STRUCTURE', name: 'Luftmessstation' }] }, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: STRUCTURE, releaseMode: 'release' }))
        expect(result).toMatchObject({ status: 'created', installationId: 'inst-2' })
        expect(portalCalls()).toEqual(['POST /v1/use-cases'])
    })
})

describe('installEntry, demo data and dashboards', () => {
    it('writes the demo broker into the data sources that declare it', async () => {
        vi.stubEnv('DEMO_DATASOURCE_BROKER_URL', 'tcp://demo-broker:1883')
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        const sources = installRequest().package.members.filter((member) => member.kind === 'datasource')
        expect(sources.length).toBeGreaterThan(0)
        for (const source of sources) expect(source.content.urls).toEqual(['tcp://demo-broker:1883'])
    })

    it("writes the person's own broker into them, and nothing for an install whose data comes later", async () => {
        vi.stubEnv('DEMO_DATASOURCE_BROKER_URL', 'tcp://demo-broker:1883')
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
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
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        on('PUT', `${SIM}/simulations/inst-1--`, json({}))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(demoStep(result)).toMatchObject({ tone: 'success', text: expect.stringMatching(/^Demo-Daten laufen: [1-9]\d* Datenstr(om|öme)$/) })
        expect(events.findIndex((event) => event.startsWith(`PUT ${SIM}`))).toBeGreaterThan(events.indexOf(`POST ${PORTAL}/v1/use-cases`))
    })

    it('installs all the same when the simulator is not set up, and says so', async () => {
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(result.status).toBe('created')
        expect(demoStep(result)).toEqual({ tone: 'warn', text: 'Demo-Daten nicht gestartet: Auf dieser Instanz ist kein Demo-Daten-Simulator eingerichtet' })
        expect(result.detail).not.toContain('SIMULATOR_API_URL')
    })

    it('reports a failing simulator as a remark, never as a failed install', async () => {
        vi.stubEnv('SIMULATOR_API_URL', SIM)
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        on('PUT', `${SIM}/simulations/`, json({ error: 'Broker nicht erreichbar' }, 502, 'Bad Gateway'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(result.status).toBe('created')
        expect(demoStep(result)).toMatchObject({ tone: 'warn', text: expect.stringMatching(/^Demo-Daten nicht gestartet: .*Broker nicht erreichbar/) })
        expect(demoStep(result)?.text).toMatch(/unter „Installiert“ erneut starten$/)
    })

    it('says plainly that a package without demo data has none, and asks the simulator nothing', async () => {
        vi.stubEnv('SIMULATOR_API_URL', SIM)
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        const result = await installEntry(null, form({ entryId: TREES, datapoolId: 'pool-1', dataSourceMode: 'demo' }))
        expect(result.status).toBe('created')
        expect(demoStep(result)).toEqual({ tone: 'neutral', text: 'Dieses Paket bringt keine Demo-Daten mit' })
        expect(result.detail).not.toContain('Dashboard')
        expect(requests.some(({ url }) => url.startsWith(SIM))).toBe(false)
    })

    it('leaves a packaged dashboard out while the platform does not import it, and says so', async () => {
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        platformTakesAll()
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1' }))
        // Not even an empty one: it would block the uninstall.
        expect(portalCalls()).toEqual(['POST /v1/use-cases'])
        expect(result.status).toBe('created')
        expect(result.outcome?.steps).toContainEqual({
            tone: 'warn',
            text: 'Ohne Dashboard installiert: Diese Version der Plattform übernimmt noch keine Dashboards aus Paketen',
        })
    })

    it('hands the dashboard to the platform for the new dataset, and says when it shows data', async () => {
        platform.importsDashboards = true
        vi.mocked(fetchInstalledDashboards).mockResolvedValue([{ id: 'dash-1', title: 'Verkehr', released: false }])
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        platformTakesAll()
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1' }))
        const handed = requests.find(({ url }) => url.endsWith('/v1/datasets/ds-1/visualizations'))
        expect(handed?.body).toMatchObject({ visualizationType: 'DASHBOARD', released: false })
        expect(result.detail).toContain('Dashboard „Verkehr“ im Portal angelegt. Superset übernimmt es, sobald der Datensatz freigegeben ist')
    })

    it('reports a dashboard the platform refuses as a remark, never as a failed install', async () => {
        platform.importsDashboards = true
        on('POST', `${PORTAL}/v1/use-cases`, json(RECEIPT, 201, 'Created'))
        on('POST', `${PORTAL}/v1/datasets/ds-1/visualizations`, json({ detail: 'Bundle ungültig' }, 422, 'Unprocessable'))
        const result = await installEntry(null, form({ entryId: TRAFFIC, datapoolId: 'pool-1' }))
        expect(result.status).toBe('created')
        expect(result.detail).toMatch(/Dashboard „[^“]+“ NICHT angelegt: 422 Bundle ungültig/)
    })
})

describe('uninstallInstallation', () => {
    beforeEach(() => {
        vi.stubEnv('SIMULATOR_API_URL', SIM)
        on('GET', `${SIM}/simulations`, json({ simulations: [{ id: 'inst-1--zaehler' }, { id: 'inst-2--zaehler' }] }))
        on('DELETE', `${SIM}/simulations/`, empty(204))
    })

    it('cleans up the demo streams only after the platform removed the installation', async () => {
        on('DELETE', `${PORTAL}/v1/use-cases/inst-1`, empty(204))
        const result = await uninstallInstallation(null, form({ installationId: 'inst-1' }))
        expect(result).toMatchObject({ status: 'uninstalled', httpStatus: 204 })
        expect(result.detail).toBe('Deinstalliert · Demo-Daten beendet (1 Datenstrom)')
        // Only this installation's streams. Superset is the platform's own part of the uninstall.
        expect(requests.filter(({ method, url }) => method === 'DELETE' && url.startsWith(SIM)).map(({ url }) => url)).toEqual([`${SIM}/simulations/inst-1--zaehler`])
        const removed = events.indexOf(`DELETE ${PORTAL}/v1/use-cases/inst-1`)
        expect(removed).toBeGreaterThanOrEqual(0)
        expect(events.indexOf(`GET ${SIM}/simulations`)).toBeGreaterThan(removed)
    })

    it('leaves the simulator alone when the platform refuses the uninstall', async () => {
        on('DELETE', `${PORTAL}/v1/use-cases/inst-1`, json({ detail: 'Datensatz ist freigegeben' }, 409, 'Conflict'))
        const result = await uninstallInstallation(null, form({ installationId: 'inst-1' }))
        expect(result).toMatchObject({ status: 'conflict', detail: 'Datensatz ist freigegeben' })
        expect(requests.filter(({ url }) => url.startsWith(SIM))).toEqual([])
    })

    it('stays uninstalled when a cleanup fails, and names the failure', async () => {
        on('DELETE', `${PORTAL}/v1/use-cases/inst-1`, empty(204))
        routes = routes.filter(([method, prefix]) => !(method === 'GET' && prefix === `${SIM}/simulations`))
        on('GET', `${SIM}/simulations`, json({ error: 'Simulator startet neu' }, 503, 'Service Unavailable'))
        const result = await uninstallInstallation(null, form({ installationId: 'inst-1' }))
        expect(result.status).toBe('uninstalled')
        expect(result.detail).toContain('Demo-Daten nicht beendet: Simulator startet neu')
    })

    it('refuses a request without an installation id, and asks nobody', async () => {
        const result = await uninstallInstallation(null, form({}))
        expect(result).toMatchObject({ status: 'error', detail: 'installationId fehlt' })
        expect(requests).toEqual([])
    })
})
