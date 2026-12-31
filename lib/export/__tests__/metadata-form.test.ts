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

describe('pictures in the Steckbrief', () => {
    it('are not asked for: the detail page does not show them yet', () => {
        expect(html).not.toMatch(/Bild|HTTPS|lucide-trash/)
    })
})
