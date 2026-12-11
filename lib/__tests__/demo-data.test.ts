import { describe, expect, it } from 'vitest'

import { demoDataState, streamCount } from '@/lib/demo-data'

describe('demoDataState', () => {
    it('is none for a package without demo data, whatever the instance has set up', () => {
        expect(demoDataState(false, true)).toBe('none')
        expect(demoDataState(false, false)).toBe('none')
    })

    it('needs a simulator on the instance before demo data can run', () => {
        expect(demoDataState(true, false)).toBe('no-simulator')
        expect(demoDataState(true, true)).toBe('ready')
    })
})

describe('streamCount', () => {
    it('counts data streams in words a person reads', () => {
        expect(streamCount(1)).toBe('1 Datenstrom')
        expect(streamCount(3)).toBe('3 Datenströme')
    })
})
