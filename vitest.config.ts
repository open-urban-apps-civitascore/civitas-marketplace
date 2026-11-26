import path from 'node:path'

import { defineConfig } from 'vitest/config'

export default defineConfig({
    resolve: {
        alias: {
            // Mirror tsconfig's '@/*' path alias.
            '@': path.resolve(import.meta.dirname),
            // Next.js resolves this mark only in its own build.
            'server-only': path.resolve(import.meta.dirname, 'lib/__tests__/stubs/server-only.ts'),
        },
    },
    test: {
        environment: 'node',
        include: ['lib/**/__tests__/**/*.test.ts'],
        setupFiles: ['./vitest.setup.ts'],
    },
})
