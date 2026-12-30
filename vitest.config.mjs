import { defineConfig, configDefaults } from 'vitest/config'

// Copies of other people's repositories live in raw/ (working copies, the published copy of a system): never run their tests.
// Tests that start real processes and servers (a stand-in Storybook, a test site) take longer than the 5 s default when the whole suite runs at once.
export default defineConfig({ test: { testTimeout: 30000, hookTimeout: 30000, exclude: [...configDefaults.exclude, 'raw/**', 'deleted/**', '.next*/**', 'published/**', 'data/systems/*/files/**'] } })
