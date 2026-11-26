import 'server-only'

import { logFailedCall, messageOf, statusOf } from '@/lib/server-log'

/**
 * The portal-backend as this server reaches it: its address, the user's token and the log line of a
 * failed call, in one place.
 *
 * A refusal comes back as the platform's response, because what it means is the caller's to say.
 * Only a call without an answer throws, as PortalUnreachableError.
 *
 * No time limit of its own: the gateway in front of the portal ends a call after its route timeout.
 *
 * No session import: callers pass the token, so the module stays testable without the framework.
 */

/** Rows per page of a list. The platform's default of 20 would hide rows without a word. */
export const PORTAL_PAGE_SIZE = 200

/** A guard against a platform that ignores `page`: 5,000 rows, far beyond any instance today. */
export const PORTAL_MAX_PAGES = 25

export class PortalUnreachableError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'PortalUnreachableError'
    }
}

export function portalBase(): string {
    return `${process.env.API_BASE_URL}:${process.env.API_PORT}`
}

export interface PortalRequest {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
    /** Sent as JSON. */
    body?: unknown
}

export async function portalFetch(accessToken: string, path: string, request: PortalRequest = {}): Promise<Response> {
    const method = request.method ?? 'GET'
    const startedAt = Date.now()
    let response: Response
    try {
        response = await fetch(`${portalBase()}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                ...(request.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            },
            ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
            cache: 'no-store',
        })
    } catch (error) {
        const reason = messageOf(error)
        logFailedCall('portal', method, path, reason, startedAt)
        throw new PortalUnreachableError(reason)
    }
    // A 404 is an answer every caller expects: the thing is not there.
    if (!response.ok && response.status !== 404) {
        logFailedCall('portal', method, path, statusOf(response), startedAt)
    }
    return response
}

/** The platform's own sentence for a refusal, where it sends one. */
export async function problemDetail(response: Response): Promise<string | undefined> {
    const problem = (await response.json().catch(() => null)) as { detail?: unknown } | null
    return typeof problem?.detail === 'string' && problem.detail ? problem.detail : undefined
}

export type PortalList<Row> =
    | {
          ok: true
          rows: Row[]
          /** False when the page guard stopped the read: the last rows are missing. */
          isComplete: boolean
      }
    | { ok: false; status: number; statusText: string; detail?: string }

interface Page<Row> {
    content?: Row[]
    last?: boolean
    totalPages?: number
}

/**
 * Every row of a paged list. The platform's own `last` or `totalPages` decides where it sends them,
 * so a page cap below our page size cannot end the read early. Without either, a page that is not
 * full is the last one.
 */
export async function portalListAll<Row>(accessToken: string, path: string): Promise<PortalList<Row>> {
    const rows: Row[] = []
    const join = path.includes('?') ? '&' : '?'
    for (let page = 0; page < PORTAL_MAX_PAGES; page++) {
        const response = await portalFetch(accessToken, `${path}${join}size=${PORTAL_PAGE_SIZE}&page=${page}`)
        if (!response.ok) {
            const detail = await problemDetail(response)
            return { ok: false, status: response.status, statusText: response.statusText, ...(detail ? { detail } : {}) }
        }
        const body = (await response.json()) as Page<Row> | Row[]
        // A list the platform does not page comes whole.
        if (Array.isArray(body)) return { ok: true, rows: [...rows, ...body], isComplete: true }
        const content = body.content ?? []
        rows.push(...content)
        // An empty page ends the read whatever the metadata says.
        const lastPage =
            content.length === 0 ||
            (body.last ?? (body.totalPages !== undefined ? page + 1 >= body.totalPages : content.length < PORTAL_PAGE_SIZE))
        if (lastPage) return { ok: true, rows, isComplete: true }
    }
    return { ok: true, rows, isComplete: false }
}
