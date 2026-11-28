import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'

import base from './vitest.config'

// Stryker rewrites the source files in its sandbox: a test that reads them as text fails there and says nothing about a mutant.
export default mergeConfig(
    base,
    defineConfig({ test: { exclude: [...configDefaults.exclude, 'lib/export/__tests__/wording.test.ts'] } }),
)
