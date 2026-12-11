import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { voluntaryParts } from '@/lib/export/steckbrief-progress'
import { MetadataForm } from '@/components/export/metadata-form'

const value = { fields: {}, themes: [], media: [{ src: 'https://musterhausen.example/karte.png', alt: 'Karte', caption: '' }] }
const html = renderToStaticMarkup(
    createElement(MetadataForm, {
        value,
        parts: voluntaryParts(value, '', false),
        onChange: () => {},
        keywords: '',
        onKeywordsChange: () => {},
    }),
)

describe('a picture in the Steckbrief', () => {
    it('is removed by a delete icon that names which picture it removes', () => {
        const button = html.match(/<button[^>]*aria-label="Bild 1 entfernen"[^>]*>([\s\S]*?)<\/button>/)
        expect(button?.[1]).toMatch(/^<svg[^>]*lucide-trash/)
        expect(button?.[1].replace(/<svg[\s\S]*<\/svg>/, '')).toBe('')
    })
})
