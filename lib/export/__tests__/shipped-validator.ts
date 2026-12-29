/**
 * Runs the validator that every package ships (`ci/validate-bundle.py`) for the tests; not a test
 * file of its own.
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { VALIDATE_BUNDLE_SCRIPT } from '@/lib/export/validate-bundle-script'

/** Tests that need the script are skipped without it, so CI without Python still passes the rest. */
export const hasPython = spawnSync('python3', ['--version']).status === 0

export interface ValidatorRun {
    /** 0 means that the package passed. */
    status: number | null
    output: string
    errors: string[]
}

/** Writes the files of a package to a temp directory and runs the script on them. */
export function runShippedValidator(files: Record<string, string>): ValidatorRun {
    const dir = mkdtempSync(join(tmpdir(), 'shipped-validator-'))
    try {
        for (const [path, content] of Object.entries({ 'ci/validate-bundle.py': VALIDATE_BUNDLE_SCRIPT, ...files })) {
            mkdirSync(dirname(join(dir, path)), { recursive: true })
            writeFileSync(join(dir, path), content)
        }
        const run = spawnSync('python3', ['ci/validate-bundle.py'], { cwd: dir, encoding: 'utf8' })
        const errors = run.stdout
            .split('\n')
            .filter((line) => line.startsWith('  - '))
            .map((line) => line.slice(4))
        return { status: run.status, output: `${run.stdout}${run.stderr}`, errors }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}
