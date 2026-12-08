"use strict";

const { defineConfig, devices } = require("@playwright/test");

const previewPort = Number(process.env.ANIME_PLAYWRIGHT_PORT || 43311);
if (!Number.isInteger(previewPort) || previewPort < 1024 || previewPort > 65535) {
    throw Error("ANIME_PLAYWRIGHT_PORT must be a loopback port between 1024 and 65535.");
}
const baseURL = `http://127.0.0.1:${previewPort}`;

module.exports = defineConfig({
    testDir: "./tests/browser",
    testMatch: "*.spec.cjs",
    timeout: 120_000,
    expect: { timeout: 15_000 },
    forbidOnly: Boolean(process.env.CI),
    workers: 2,
    outputDir: "artifacts/playwright-results",
    reporter: [
        ["list"],
        ["json", { outputFile: "artifacts/playwright-report.json" }],
        ["html", { open: "never", outputFolder: "artifacts/playwright-report" }]
    ],
    use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
    projects: [
        { name: "chromium", use: devices["Desktop Chrome"] },
        { name: "chromium-touch", use: devices["Pixel 7"] },
        { name: "firefox", use: devices["Desktop Firefox"] },
        { name: "webkit-mobile", use: devices["iPhone 15"] }
    ],
    webServer: {
        command: `node tools/integration-preview/serve.cjs ${previewPort}`,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 45_000
    }
});
