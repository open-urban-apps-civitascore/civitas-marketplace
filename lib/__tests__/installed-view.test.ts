import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/install-actions', () => ({ installEntry: vi.fn(), uninstallInstallation: vi.fn() }))
vi.mock('@/lib/simulator-actions', () => ({ startDemoData: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))

import { InstallationFlow } from '@/components/catalog/installation-section'
import { InstalledView } from '@/components/catalog/installed-view'
import type { InstallResult } from '@/lib/install-actions'

const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const RESULT: InstallResult = {
    status: 'created',
    detail: 'Alles in einer Zeile',
    httpStatus: 201,
    installationId: 'i-1',
    outcome: {
        title: 'Verkehrszählung',
        version: '1.4.0',
        counts: [{ count: 1, label: 'Pipeline' }],
        steps: [
            { tone: 'success', text: 'Datenpool neu angelegt' },
            { tone: 'warn', text: 'Dashboard ließ sich nicht einspielen' },
        ],
    },
}

const overview = (actions?: boolean) =>
    createElement(InstallationFlow, {
        installation: { id: 'i-1', dataSets: [{ id: 'ds-1', name: 'Verkehrszählung' }] },
        datasets: [{ id: 'ds-1', name: 'Verkehrszählung', overview: { status: 'DRAFT', datapool: { id: 'dp-1', name: 'Verkehr' } } }],
        dashboards: [{ title: 'Verkehr im Blick', url: 'https://superset.example/superset/dashboard/verkehr-1/', id: 'dash-1', released: true }],
        streams: [],
        demoDataEntryId: 'urn:openurbanapps:usecase:verkehrszaehlung',
        actions,
    })

describe('the last view of the install dialog', () => {
    it('shows what is there now, with the ways into the portal and Superset', () => {
        const html = renderToStaticMarkup(createElement(InstalledView, { result: RESULT, draft: true, overview: overview(false) }))
        expect(html).toContain('href="https://superset.example/superset/dashboard/verkehr-1/"')
        expect(html).toMatch(/href="[^"]*ds-1[^"]*"/)
        expect(text(html)).toContain('Noch ein Entwurf')
    })

    it('names what did not work beside the overview, and leaves out what the overview already shows', () => {
        const said = text(renderToStaticMarkup(createElement(InstalledView, { result: RESULT, draft: false, overview: overview(false) })))
        expect(said).toContain('Dashboard ließ sich nicht einspielen')
        expect(said).not.toContain('Datenpool neu angelegt')
        expect(said).not.toContain('Noch ein Entwurf')
    })

    it('falls back to the result as a list where no overview is at hand', () => {
        const said = text(renderToStaticMarkup(createElement(InstalledView, { result: RESULT, draft: true })))
        expect(said).toContain('Installiert: „Verkehrszählung“ v1.4.0')
        expect(said).toContain('Datenpool neu angelegt')
    })

    it('offers maintenance on the page only, not in the dialog', () => {
        expect(text(renderToStaticMarkup(overview()))).toContain('Keine Demo-Daten aktiv')
        expect(text(renderToStaticMarkup(overview(false)))).not.toContain('Keine Demo-Daten aktiv')
        const buttons = (actions?: boolean) => renderToStaticMarkup(overview(actions)).match(/<button/g)?.length ?? 0
        expect(buttons(false)).toBe(0)
        expect(buttons()).toBeGreaterThan(0)
    })
})
