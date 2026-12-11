import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/link', () => ({
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement('a', { href, ...rest }, children),
}))

import { ArrivedNotice } from '@/components/export/arrived-shares'
import { afterReading, NOTHING_SEEN, parseSeen, withoutArrived } from '@/lib/export/arrived-shares'
import { strictProblemsOf } from './wording-rules'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

describe('a share that left „In Arbeit“ for the catalogue', () => {
    it('is told once it was seen in progress in this browser', () => {
        const seen = afterReading(NOTHING_SEEN, { inProgress: ['a', 'b'], published: ['old'] })
        expect(seen).toEqual({ waiting: ['a', 'b'], arrived: [] })
        const later = afterReading(seen, { inProgress: ['b'], published: ['old', 'a'] })
        expect(later).toEqual({ waiting: ['b'], arrived: ['a'] })
    })

    it('stays told over further readings, until it is closed', () => {
        const told = { waiting: [], arrived: ['a'] }
        const reading = { inProgress: [], published: ['a'] }
        expect(afterReading(told, reading)).toEqual(told)
        expect(afterReading(withoutArrived(told), reading)).toEqual(NOTHING_SEEN)
    })

    it('says nothing for one withdrawn, or taken out of the catalogue again', () => {
        expect(afterReading({ waiting: ['a'], arrived: ['c'] }, { inProgress: [], published: [] })).toEqual(NOTHING_SEEN)
    })

    it('tells a version that went back to work and arrives again', () => {
        expect(afterReading({ waiting: [], arrived: ['a'] }, { inProgress: ['a'], published: [] })).toEqual({ waiting: ['a'], arrived: [] })
    })

    it('drops what it cannot read', () => {
        expect(parseSeen('{')).toEqual(NOTHING_SEEN)
        expect(parseSeen(null)).toEqual(NOTHING_SEEN)
        expect(parseSeen('{"waiting":[1,"a"],"arrived":"x"}')).toEqual({ waiting: ['a'], arrived: [] })
    })
})

describe('the notice on „In Arbeit“', () => {
    const one = { key: 'a', name: 'Baumkataster 1.0.0', href: '/use-cases/stadt/baeume' }

    it('names the share, leads to its entry, and can be closed', () => {
        const html = renderToStaticMarkup(createElement(ArrivedNotice, { shares: [one], onClose: () => {} }))
        expect(text(html)).toContain('Baumkataster 1.0.0 steht jetzt im Katalog.')
        expect(html).toContain('href="/use-cases/stadt/baeume"')
        expect(html).toContain('aria-label="Hinweis schließen"')
        expect(strictProblemsOf(text(html))).toEqual([])
    })

    it('lists several together, and shows nothing without any', () => {
        const html = renderToStaticMarkup(createElement(ArrivedNotice, { shares: [one, { key: 'b', name: 'Radwege 2.0.0', href: '/use-cases/stadt/radwege' }], onClose: () => {} }))
        expect(text(html)).toContain('2 Anwendungsfälle stehen jetzt im Katalog')
        expect(html).toContain('href="/use-cases/stadt/radwege"')
        expect(renderToStaticMarkup(createElement(ArrivedNotice, { shares: [], onClose: () => {} }))).toBe('')
    })
})
