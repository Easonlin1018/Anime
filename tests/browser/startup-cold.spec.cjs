"use strict";

const { test, expect } = require("@playwright/test");
const { appReady } = require("./series-category-audit.cjs");

test("two cold pages become writable after the second page misses an audit reply", async ({ page, context, baseURL }) => {
    await context.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
    const second = await context.newPage();
    await second.addInitScript(() => {
        const post = ServiceWorker.prototype.postMessage;
        let missedAudit = false;
        ServiceWorker.prototype.postMessage = function (message, ...args) {
            if (message?.type === "GET_ACTIVE_SHELL_AUDIT" && !missedAudit) {
                missedAudit = true;
                return;
            }
            return post.call(this, message, ...args);
        };
    });
    await Promise.all([page, second].map(tab => tab.goto("/Anime/", { waitUntil:"domcontentloaded" })));
    await Promise.all([page, second].map(tab => appReady(tab, "series-storage-integration-46")));
    for (const tab of [page, second]) {
        expect(await tab.evaluate(async () => {
            await window.animeStorageReady;
            return {
                writable:await window.withAnimeStorageWrite(() => true, { hydrate:false }),
                persisted:window.__ANIME_STARTUP_STORAGE__.persisted,
                recoveryPending:window.__ANIME_STARTUP_STORAGE__.recoveryPending
            };
        })).toEqual({ writable:true, persisted:true, recoveryPending:false });
    }
});

test("a still-uncontrolled page leaves the verified app read-only with a version warning", async ({ page, context, baseURL }) => {
    await context.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
    await context.route("**/Anime/startup-legacy-test.html", route => route.fulfill({
        contentType:"text/html",
        body:"<!doctype html><title>Uncontrolled older page</title>"
    }));
    const older = await context.newPage();
    await older.goto("/Anime/startup-legacy-test.html");
    await page.goto("/Anime/", { waitUntil:"domcontentloaded" });
    await appReady(page, "series-storage-integration-46");
    await expect(page.locator("#anime-startup-storage-warning")).toContainText("請關閉本站其他分頁");
    expect(await page.evaluate(() => {
        const { persisted, recoveryPending } = window.__ANIME_STARTUP_STORAGE__;
        return { persisted, recoveryPending };
    })).toEqual({ persisted:false, recoveryPending:true });
    expect(await older.evaluate(() => navigator.serviceWorker.controller === null)).toBe(true);
});
