import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// A static render calls no action and runs no router.
vi.mock('@/lib/install-actions', () => ({ uninstallInstallation: vi.fn(), reimportDashboards: vi.fn() }))
vi.mock('@/lib/simulator-actions', () => ({ startDemoData: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('next/link', () => ({
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement('a', { href, ...rest }, children),
}))

import { InstallationSection } from '@/components/catalog/installation-section'
import { startFeedback, StartDemoDataRow } from '@/components/installed/start-demo-data'
import type { InstallationStream } from '@/lib/simulator/registration'

/** What a reader meets: the text, without markup and without the script React adds to a form. */
const text = (html: string) =>
    html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const section = (streams: InstallationStream[] | null, demoDataEntryId?: string) =>
    text(
        renderToStaticMarkup(
            createElement(InstallationSection, {
                installation: { id: 'inst-1' },
                dataset: null,
                dashboards: [],
                streams,
                demoDataEntryId,
            }),
        ),
    )

describe('the use-case page after an install', () => {
    it('says nothing about demo data for a package that brings none', () => {
        expect(section([])).not.toContain('Demo-Daten')
    })

    it('says nothing about demo data while the simulator cannot be asked', () => {
        expect(section(null, 'urn:openurbanapps:usecase:verkehrszaehlung')).not.toContain('Demo-Daten')
    })

    it('offers to start the demo data when none run, without guessing why', () => {
        const page = section([], 'urn:openurbanapps:usecase:verkehrszaehlung')
        expect(page).toContain('Keine Demo-Daten aktiv')
        expect(page).toContain('Demo-Daten starten')
        expect(page).not.toMatch(/Neustart|neu gestartet|Streams/)
    })
})

describe('the installed page', () => {
    it('names the state and the action in plain words', () => {
        const row = text(renderToStaticMarkup(createElement(StartDemoDataRow, { installationId: 'inst-1', catalogEntryId: 'urn:x' })))
        expect(row).toBe('Demo-Daten Keine Demo-Daten aktiv Demo-Daten starten')
    })
})

describe('startFeedback', () => {
    it('counts data streams, not streams', () => {
        expect(startFeedback({ status: 'ok', registered: 3 })).toBe('Demo-Daten laufen: 3 Datenströme.')
        expect(
            startFeedback({ status: 'partial', registered: 1, failed: [{ streamName: 'Zähler B', detail: 'Broker nicht erreichbar' }] }),
        ).toBe('Demo-Daten laufen nur teilweise: 1 Datenstrom gestartet, nicht gestartet: Zähler B (Broker nicht erreichbar).')
    })

    it('passes on why nothing started', () => {
        expect(startFeedback({ status: 'error', detail: 'Dieses Paket bringt keine Demo-Daten mit.' })).toBe(
            'Demo-Daten nicht gestartet: Dieses Paket bringt keine Demo-Daten mit.',
        )
    })
})
