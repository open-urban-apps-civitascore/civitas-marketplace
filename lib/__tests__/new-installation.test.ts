import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { NewInstallationView } from '@/components/installed/new-installation'
import { keepInstallOutcome, newInstallationHref, readInstallOutcome } from '@/lib/install-result'

const outcome = { title: 'Kiez-Baumkataster', version: '1.0.0', counts: [{ count: 1, label: 'Pipeline' }], steps: [{ tone: 'warn' as const, text: 'Dashboard ließ sich nicht einspielen' }] }

function memory() {
    const values = new Map<string, string>()
    return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) }
}

describe('the result of an install, carried to „Installiert“', () => {
    it('belongs to its installation only, and the next one replaces it', () => {
        const storage = memory()
        keepInstallOutcome(storage, 'i-1', outcome)
        expect(readInstallOutcome(storage.getItem('marketplace.install-result.v1'), 'i-1')).toEqual(outcome)
        expect(readInstallOutcome(storage.getItem('marketplace.install-result.v1'), 'i-2')).toBeUndefined()
        keepInstallOutcome(storage, 'i-2', outcome)
        expect(readInstallOutcome(storage.getItem('marketplace.install-result.v1'), 'i-1')).toBeUndefined()
    })

    it('survives a browser that keeps nothing, and content it cannot read', () => {
        expect(() => keepInstallOutcome({ setItem: () => { throw new Error('full') } }, 'i-1', outcome)).not.toThrow()
        expect(() => keepInstallOutcome(undefined, 'i-1', outcome)).not.toThrow()
        expect(readInstallOutcome('{', 'i-1')).toBeUndefined()
        expect(readInstallOutcome('{"installationId":"i-1","outcome":{"title":"x"}}', 'i-1')).toBeUndefined()
        expect(readInstallOutcome(null, 'i-1')).toBeUndefined()
    })

    it('has an address that opens the page at the new installation', () => {
        expect(newInstallationHref('a b')).toBe('/installed?new=a%20b')
    })

    it('shows the result on the card, with what did not work', () => {
        const html = renderToStaticMarkup(createElement(NewInstallationView, { outcome }, 'Karte'))
        expect(html).toContain('Installiert: „Kiez-Baumkataster“ v1.0.0')
        expect(html).toContain('Dashboard ließ sich nicht einspielen')
        expect(html).toContain('Karte')
        expect(renderToStaticMarkup(createElement(NewInstallationView, {}, 'Karte'))).not.toContain('Installiert:')
    })
})
