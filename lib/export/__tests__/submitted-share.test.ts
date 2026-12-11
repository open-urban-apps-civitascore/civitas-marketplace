import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/export-actions', () => ({ proposeSharedCatalogEntry: vi.fn() }))
vi.mock('next/link', () => ({
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement('a', { href, ...rest }, children),
}))

import { SubmittedShare, submittedRow } from '@/components/export/submitted-share'
import type { SharedPackageRow } from '@/lib/export/share-listing'

const WEB = 'https://gitlab.example/group/catalog/-/merge_requests'
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const row = (facts: Partial<SharedPackageRow> = {}): SharedPackageRow => ({
    key: 't#export/baeume-1.0.0',
    targetKey: 't',
    targetLabel: 'Ablage',
    slug: 'baeume',
    version: '1.0.0',
    displayName: 'Baumkataster',
    source: { kind: 'dataset', id: 'ds-1', instance: 'https://portal.example' },
    bundleMr: { url: `${WEB}/5`, state: 'opened' },
    bundle: { state: 'mr-open', mrUrl: `${WEB}/5` },
    ...facts,
})
const accepted = row({
    bundleMr: { url: `${WEB}/5`, state: 'merged' },
    bundle: { state: 'on-base', packageId: 'urn:stadt:usecase:baeume', verification: { state: 'verified' } },
    catalog: { state: 'none' },
})

const render = (props: Partial<Parameters<typeof SubmittedShare>[0]> = {}) =>
    renderToStaticMarkup(
        createElement(SubmittedShare, {
            shared: { slug: 'baeume', version: '1.0.0' },
            row: row(),
            reading: 'read',
            checking: false,
            proposing: false,
            onCheck: () => {},
            onPropose: () => {},
            ...props,
        }),
    )

describe('step 3 after a reload, once the package is submitted (UX-Test 1, 20)', () => {
    it('shows where the submitted version stands, and that the form is behind', () => {
        const said = text(render())
        expect(said).toContain('Baumkataster Version 1.0.0 ist eingereicht')
        expect(said).toContain('In Prüfung Wartet auf das Katalog-Team Paket-Vorschlag !5 ansehen')
        expect(said).toContain('Stand prüfen')
        expect(said).not.toContain('Zur Prüfung einreichen')
    })

    it('goes on with the entry from there once the package is accepted', () => {
        const html = render({ row: accepted })
        expect(html).toMatch(/<button[^>]*bg-primary[^>]*>[\s\S]*?Katalog-Eintrag vorschlagen<\/button>/)
        expect(text(render({ row: accepted, catalogBlocker: 'Der Katalog ist noch nicht eingerichtet.' }))).toContain('Der Katalog ist noch nicht eingerichtet.')
    })

    it('becomes the success page once the version is in the catalogue, with the way there and the way out', () => {
        const listed = row({ ...accepted, packageId: 'urn:stadt:usecase:baeume', catalog: { state: 'listed' } })
        const html = render({ row: listed })
        expect(text(html)).toContain('„Baumkataster“ ist jetzt im Katalog')
        expect(html).toMatch(/<a href="\/use-cases\/stadt\/baeume"[^>]*bg-primary[^>]*>Im Katalog ansehen<\/a>/)
        expect(html).toMatch(/<a href="\/export\/shared"[^>]*>Fertig<\/a>/)
        expect(html).not.toContain('ist eingereicht')
        expect(html).not.toContain('<ol')
        expect(html).not.toContain('Merge Request')
    })

    it('spins while GitLab is asked, and says when the version is not in the list', () => {
        const loading = render({ row: undefined, reading: 'loading' })
        expect(loading).toContain('animate-spin')
        expect(text(loading)).toContain('Stand bei GitLab wird abgefragt …')
        const missing = text(render({ row: undefined }))
        expect(missing).toContain('Version 1.0.0 steht bei GitLab noch nicht in der Liste.')
        expect(missing).toContain('Erneut versuchen')
        expect(text(render({ row: undefined, reading: 'failed' }))).toContain('Der Stand ließ sich gerade nicht abfragen.')
    })

    it('shows no steps for a version withdrawn meanwhile, only where it went', () => {
        const html = render({ row: row({ bundleMr: { url: `${WEB}/5`, state: 'closed' }, bundle: { state: 'none' }, withdrawn: true }) })
        expect(text(html)).toContain('Version 1.0.0 ist beendet (Zurückgezogen).')
        expect(html).toContain('href="/export/ended"')
        expect(html).not.toContain('<ol')
    })

    it('leads on to a new version after a "no"', () => {
        const declined = { iid: 5, mrUrl: `${WEB}/5`, closedAt: '2026-10-21T10:00:00.000Z', reason: { kind: 'given' as const, text: 'Bitte mit Lizenz.' } }
        const html = render({ row: row({ bundleMr: { url: `${WEB}/5`, state: 'closed' }, bundle: { state: 'none', mrUrl: `${WEB}/5`, declined } }) })
        expect(text(html)).toContain('Bitte mit Lizenz.')
        expect(html).toContain('href="/export/new?source=dataset:ds-1&amp;from=1.0.0&amp;package=baeume"')
    })

    it('gives the team’s reason for a refused package, which the list reads from its proposal', () => {
        const closed = { kind: 'bundle' as const, iid: 5, url: `${WEB}/5`, state: 'closed', closedAt: '2026-10-21T10:00:00.000Z', closedBy: 'spaudanjo', reason: { kind: 'given' as const, text: 'Bitte mit Lizenz.' } }
        const html = render({ row: row({ bundleMr: { url: `${WEB}/5`, state: 'closed' }, bundle: undefined, proposals: [closed] }) })
        expect(text(html)).toContain('nicht angenommen am 21.10.')
        expect(text(html)).toContain('Grund (spaudanjo): „Bitte mit Lizenz.“')
    })

    it('finds the version by package and number, the one from this dataset first', () => {
        const other = row({ key: 'u#x', targetKey: 'u', source: { kind: 'dataset', id: 'ds-2', instance: 'x' } })
        expect(submittedRow([other, row()], { slug: 'baeume', version: '1.0.0' }, 'ds-1')?.key).toBe('t#export/baeume-1.0.0')
        expect(submittedRow([other], { slug: 'baeume', version: '1.0.0' }, 'ds-1')?.key).toBe('u#x')
        expect(submittedRow([row()], { slug: 'baeume', version: '1.0.1' }, 'ds-1')).toBeUndefined()
    })
})
