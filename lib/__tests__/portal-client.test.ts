import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PORTAL_MAX_PAGES, PORTAL_PAGE_SIZE, portalFetch, portalListAll, PortalUnreachableError } from '@/lib/portal/client'

const TOKEN = 'secret-user-token'

function json(body: unknown, status = 200, statusText = 'OK'): Response {
    return new Response(JSON.stringify(body), { status, statusText, headers: { 'Content-Type': 'application/json' } })
}

const rows = (count: number, from = 0) => Array.from({ length: count }, (_, index) => ({ id: `row-${from + index}` }))

let fetchMock: ReturnType<typeof vi.fn>
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    vi.stubEnv('API_BASE_URL', 'http://portal.test')
    vi.stubEnv('API_PORT', '8080')
    fetchMock = vi.fn(async () => json({}))
    vi.stubGlobal('fetch', fetchMock)
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit

describe('portalFetch', () => {
    it('asks the portal at its address with the user token, uncached', async () => {
        await portalFetch(TOKEN, '/v1/users/me')
        expect(fetchMock.mock.calls[0][0]).toBe('http://portal.test:8080/v1/users/me')
        expect(init().headers).toEqual({ Authorization: `Bearer ${TOKEN}` })
        expect(init()).toMatchObject({ method: 'GET', cache: 'no-store' })
    })

    it('sends a body as JSON, and a write without a body carries no content type', async () => {
        await portalFetch(TOKEN, '/v1/datapools', { method: 'POST', body: { name: 'Bäume' } })
        await portalFetch(TOKEN, '/v1/datasets/ds/stage', { method: 'POST' })
        expect(init(0).headers).toEqual({ Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' })
        expect(init(0).body).toBe('{"name":"Bäume"}')
        expect(init(1).headers).toEqual({ Authorization: `Bearer ${TOKEN}` })
        expect(init(1)).not.toHaveProperty('body')
    })

    it('names the cause of a failed connection', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:9080') }))
        await expect(portalFetch(TOKEN, '/v1/users/me')).rejects.toThrow('fetch failed (connect ECONNREFUSED 127.0.0.1:9080)')
    })

    it('hands a refusal back as the platform answered it', async () => {
        fetchMock.mockResolvedValue(json({ detail: 'Kein Recht' }, 403, 'Forbidden'))
        const response = await portalFetch(TOKEN, '/v1/datapools')
        expect(response.status).toBe(403)
        expect(await response.json()).toEqual({ detail: 'Kein Recht' })
    })
})

describe('the log line of a failed portal call', () => {
    it('names method, path, status and duration, never the token', async () => {
        fetchMock.mockResolvedValue(json({}, 503, 'Service Unavailable'))
        await portalFetch(TOKEN, '/v1/datapools?size=200&page=0')
        expect(warn).toHaveBeenCalledTimes(1)
        const line = String(warn.mock.calls[0][0])
        expect(line).toMatch(/^\[portal\] GET \/v1\/datapools\?size=200&page=0 → 503 Service Unavailable \(\d+ ms\)$/)
        expect(line).not.toContain(TOKEN)
    })

    it('is written for a call without an answer too', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'))
        await expect(portalFetch(TOKEN, '/v1/installations', { method: 'POST', body: {} })).rejects.toThrow(PortalUnreachableError)
        expect(String(warn.mock.calls[0][0])).toMatch(/^\[portal\] POST \/v1\/installations → fetch failed \(\d+ ms\)$/)
    })

    it('is not written for an answer, nor for a 404, which callers read as "not there"', async () => {
        fetchMock.mockResolvedValueOnce(json({})).mockResolvedValueOnce(json({}, 404, 'Not Found'))
        await portalFetch(TOKEN, '/v1/users/me')
        await portalFetch(TOKEN, '/v1/datasets/gone')
        expect(warn).not.toHaveBeenCalled()
    })
})

describe('portalListAll', () => {
    const urls = () => fetchMock.mock.calls.map((call) => String(call[0]))

    it('reads page after page until a page is not full', async () => {
        fetchMock
            .mockResolvedValueOnce(json({ content: rows(PORTAL_PAGE_SIZE) }))
            .mockResolvedValueOnce(json({ content: rows(3, PORTAL_PAGE_SIZE) }))
        const list = await portalListAll<{ id: string }>(TOKEN, '/v1/installations')
        expect(list).toMatchObject({ ok: true, isComplete: true })
        expect(list.ok && list.rows).toHaveLength(PORTAL_PAGE_SIZE + 3)
        expect(urls()).toEqual([
            `http://portal.test:8080/v1/installations?size=${PORTAL_PAGE_SIZE}&page=0`,
            `http://portal.test:8080/v1/installations?size=${PORTAL_PAGE_SIZE}&page=1`,
        ])
        expect(init(1).headers).toEqual({ Authorization: `Bearer ${TOKEN}` })
    })

    it('stops where the platform says the last page is', async () => {
        fetchMock.mockResolvedValueOnce(json({ content: rows(PORTAL_PAGE_SIZE), last: true }))
        expect(await portalListAll(TOKEN, '/v1/datasets')).toMatchObject({ ok: true, isComplete: true })
        fetchMock.mockResolvedValueOnce(json({ content: rows(PORTAL_PAGE_SIZE), totalPages: 1 }))
        expect(await portalListAll(TOKEN, '/v1/datasets')).toMatchObject({ ok: true, isComplete: true })
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('reads on past a page that is not full when the platform says more follow', async () => {
        // A platform that caps its pages below our size: 100 rows each.
        fetchMock
            .mockResolvedValueOnce(json({ content: rows(100), last: false }))
            .mockResolvedValueOnce(json({ content: rows(5, 100), last: true }))
        const list = await portalListAll(TOKEN, '/v1/datapools')
        expect(list.ok && list.rows).toHaveLength(105)
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('follows the page count where the platform sends no last-page marker', async () => {
        fetchMock
            .mockResolvedValueOnce(json({ content: rows(100), totalPages: 2 }))
            .mockResolvedValueOnce(json({ content: rows(5, 100), totalPages: 2 }))
        const list = await portalListAll(TOKEN, '/v1/datapools')
        expect(list.ok && list.rows).toHaveLength(105)
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('stops at an empty page, whatever the platform says', async () => {
        fetchMock.mockResolvedValueOnce(json({ content: [], last: false, totalPages: 9 }))
        expect(await portalListAll(TOKEN, '/v1/datapools')).toEqual({ ok: true, rows: [], isComplete: true })
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('takes a list the platform does not page as whole', async () => {
        fetchMock.mockResolvedValueOnce(json(rows(2)))
        expect(await portalListAll(TOKEN, '/v1/datastructures')).toEqual({ ok: true, rows: rows(2), isComplete: true })
    })

    it('adds its page to a path that already asks something', async () => {
        fetchMock.mockResolvedValueOnce(json({ content: [] }))
        await portalListAll(TOKEN, '/v1/datastructures?urn=urn%3Ax')
        expect(urls()[0]).toBe(`http://portal.test:8080/v1/datastructures?urn=urn%3Ax&size=${PORTAL_PAGE_SIZE}&page=0`)
    })

    it(`gives up after ${PORTAL_MAX_PAGES} full pages and says the list is incomplete`, async () => {
        fetchMock.mockImplementation(async () => json({ content: rows(PORTAL_PAGE_SIZE) }))
        const list = await portalListAll(TOKEN, '/v1/installations')
        expect(list).toMatchObject({ ok: true, isComplete: false })
        expect(fetchMock).toHaveBeenCalledTimes(PORTAL_MAX_PAGES)
    })

    it("answers a refusal with its status, and the platform's sentence where it sends one", async () => {
        fetchMock.mockResolvedValueOnce(json({ detail: 'Ihrer Rolle fehlt INSTALLATION_READ' }, 403, 'Forbidden'))
        expect(await portalListAll(TOKEN, '/v1/installations')).toEqual({
            ok: false,
            status: 403,
            statusText: 'Forbidden',
            detail: 'Ihrer Rolle fehlt INSTALLATION_READ',
        })
        fetchMock.mockResolvedValueOnce(new Response('', { status: 500, statusText: 'Internal Server Error' }))
        expect(await portalListAll(TOKEN, '/v1/installations')).toEqual({ ok: false, status: 500, statusText: 'Internal Server Error' })
    })
})
