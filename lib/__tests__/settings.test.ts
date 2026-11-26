import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { register } from '@/instrumentation'
import { missingSettings, REQUIRED_SETTINGS } from '@/lib/settings'

const ROOT = path.resolve(import.meta.dirname, '../..')

describe('missingSettings', () => {
    const complete = Object.fromEntries(REQUIRED_SETTINGS.map((name) => [name, 'set']))

    it('names nothing when every required setting is there', () => {
        expect(missingSettings(complete)).toEqual([])
    })

    it('names the unset ones and those left empty or blank', () => {
        expect(missingSettings({ ...complete, API_PORT: undefined, NEXTAUTH_SECRET: '', KEYCLOAK_ISSUER: '  ' })).toEqual([
            'KEYCLOAK_ISSUER',
            'NEXTAUTH_SECRET',
            'API_PORT',
        ])
    })
})

describe('the check at server start', () => {
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.restoreAllMocks()
    })

    it('names the missing settings in one log line', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        for (const name of REQUIRED_SETTINGS) vi.stubEnv(name, 'set')
        vi.stubEnv('NEXT_RUNTIME', 'nodejs')
        vi.stubEnv('API_PORT', '')
        register()
        expect(error).toHaveBeenCalledTimes(1)
        expect(String(error.mock.calls[0][0])).toMatch(/^\[settings\] not set: API_PORT - /)
    })

    it('stays quiet when everything is set, and outside the Node.js runtime', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        for (const name of REQUIRED_SETTINGS) vi.stubEnv(name, 'set')
        vi.stubEnv('NEXT_RUNTIME', 'nodejs')
        register()
        vi.stubEnv('API_PORT', '')
        vi.stubEnv('NEXT_RUNTIME', 'edge')
        register()
        expect(error).not.toHaveBeenCalled()
    })
})

/** Every setting the code reads: `process.env.X`, `env.X` of the modules that take the environment as an argument, `setting('X')`. */
function settingsReadByCode(): Map<string, string> {
    const files: string[] = []
    const walk = (dir: string) => {
        for (const entry of readdirSync(dir)) {
            const full = path.join(dir, entry)
            if (statSync(full).isDirectory()) {
                if (entry !== '__tests__') walk(full)
            } else if (/\.tsx?$/.test(entry)) files.push(full)
        }
    }
    for (const dir of ['app', 'components', 'lib']) walk(path.join(ROOT, dir))
    for (const file of ['auth.ts', 'auth.config.ts', 'proxy.ts', 'instrumentation.ts', 'next.config.ts']) {
        if (existsSync(path.join(ROOT, file))) files.push(path.join(ROOT, file))
    }
    const found = new Map<string, string>()
    for (const file of files) {
        const source = readFileSync(file, 'utf8')
        for (const pattern of [/\bprocess\.env\.([A-Z][A-Z0-9_]+)/g, /\benv\.([A-Z][A-Z0-9_]+)/g, /\bsetting\('([A-Z][A-Z0-9_]+)'\)/g]) {
            for (const match of source.matchAll(pattern)) found.set(match[1], path.relative(ROOT, file))
        }
    }
    // Set by Node and Next.js, not by whoever runs the marketplace.
    found.delete('NODE_ENV')
    found.delete('NEXT_RUNTIME')
    return found
}

describe('.env.example', () => {
    const example = readFileSync(path.join(ROOT, '.env.example'), 'utf8')
    const listed = (name: string) => new RegExp(`^#?${name}=`, 'm').test(example)

    it('lists every setting the code reads', () => {
        const unlisted = [...settingsReadByCode()].filter(([name]) => !listed(name)).map(([name, file]) => `${name} (${file})`)
        expect(unlisted).toEqual([])
    })

    it('sets the required ones rather than leaving them commented out', () => {
        expect(REQUIRED_SETTINGS.filter((name) => !new RegExp(`^${name}=.+`, 'm').test(example))).toEqual([])
    })

    it('finds the settings read in all three ways', () => {
        // A scan that found nothing would let the first test pass for the wrong reason.
        const read = settingsReadByCode()
        expect(read.has('API_BASE_URL')).toBe(true)
        expect(read.has('EXPORT_TARGET_REPOS')).toBe(true)
        expect(read.has('SUPERSET_DATABASE_NAME')).toBe(true)
    })
})
