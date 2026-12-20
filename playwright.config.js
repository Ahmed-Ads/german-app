// Playwright configuration.
// CI runs get one retry plus traces/screenshots on failure so test-results/
// contains diagnostics for the failing attempt. Local runs stay deterministic
// and fail fast without retries.
const { defineConfig } = require('@playwright/test');

const isCI = Boolean(process.env.CI);

module.exports = defineConfig({
  retries: isCI ? 1 : 0,
  reporter: isCI
    ? [['dot'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : 'list',
  use: {
    trace: isCI ? 'retain-on-failure' : 'off',
    screenshot: isCI ? 'only-on-failure' : 'off'
  }
});
