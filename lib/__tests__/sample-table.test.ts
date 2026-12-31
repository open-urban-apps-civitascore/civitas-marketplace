import { describe, expect, it } from 'vitest'

import { sampleTable } from '@/lib/sample-table'

describe('sample data as a table', () => {
    it('gives every field a column, nested ones by their path, numbers in German', () => {
        const table = sampleTable([
            { station: 'Z-004', count: 1234.5, position: { lat: 52.5, lon: 13.4 } },
            { station: 'Z-005', count: 28, extra: true },
        ])
        expect(table.columns).toEqual(['station', 'count', 'position.lat', 'position.lon', 'extra'])
        expect(table.rows).toEqual([
            ['Z-004', '1.234,5', '52,5', '13,4', ''],
            ['Z-005', '28', '', '', 'true'],
        ])
    })

    it('keeps lists and deeper values readable as text', () => {
        expect(sampleTable([{ a: [1, 2], b: { c: { d: 1 } } }]).rows).toEqual([['[1,2]', '{"d":1}']])
    })
})
