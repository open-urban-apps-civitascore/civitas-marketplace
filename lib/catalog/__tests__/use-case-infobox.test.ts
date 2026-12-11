import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { UseCaseInfobox } from '@/components/catalog/use-case-infobox'
import type { CatalogSummary } from '@/lib/catalog/types'

const entry = (contact: CatalogSummary['contact']) =>
    ({ id: 'urn:stadt:usecase:baeume', displayName: 'Bäume', description: 'Bäume', maintainer: 'Stadt', contact }) as CatalogSummary

const mailLink = (html: string) => html.match(/<a href="mailto:[^"]*" class="([^"]*)"/)?.[1] ?? ''

describe('the contact in „Auf einen Blick“', () => {
    it('makes an e-mail alone the line itself, and lets a long address wrap', () => {
        const alone = mailLink(renderToStaticMarkup(createElement(UseCaseInfobox, { entry: entry({ email: 'stadtgruen-baumkataster@beispielstadt.example' }) })))
        expect(alone).toContain('break-all')
        expect(alone).not.toContain('text-xs')
        const named = mailLink(renderToStaticMarkup(createElement(UseCaseInfobox, { entry: entry({ name: 'Grünflächenamt', email: 'gruen@beispielstadt.example' }) })))
        expect(named).toContain('text-xs')
        expect(named).toContain('break-all')
    })
})

describe('terms explained behind a „?“ in „Auf einen Blick“', () => {
    const withStatus = { ...entry(undefined), implementation: { status: 'prototyp' } } as CatalogSummary
    const withSeal = (notes?: string) =>
        ({ ...entry(undefined), curation: { tier: 'community', reviewedBy: 'Team', reviewedAt: '2026-11-01', notes } }) as CatalogSummary
    const html = (of: CatalogSummary) => renderToStaticMarkup(createElement(UseCaseInfobox, { entry: of }))

    it('puts the status explanation behind a closed „?“ next to the label', () => {
        const page = html(withStatus)
        expect(page).toMatch(/<button[^>]*aria-label="Erklärung zu „Stand der Umsetzung“"[^>]*aria-expanded="false"/)
        expect(page).toContain('Prototyp')
        expect(page).not.toContain('Die erste Entwicklung ist umgesetzt')
    })

    it('names the seal as a field and keeps its criteria behind the „?“', () => {
        const page = html(withSeal())
        expect(page).toMatch(/<dt[^>]*>Siegel/)
        expect(page).toContain('aria-label="Erklärung zu „Siegel“"')
        expect(page).toContain('Community')
        expect(page).not.toContain('Was bedeutet dieses Siegel?')
    })

    it('keeps what the reviewer wrote about this entry in sight', () => {
        expect(html(withSeal('Nur mit eigenem Sensor sinnvoll.'))).toContain('Nur mit eigenem Sensor sinnvoll.')
    })

    it('offers no „?“ where there is nothing to explain', () => {
        expect(html(entry(undefined))).not.toContain('Erklärung zu')
    })
})
