"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const html = readFileSync(path.join(__dirname, "../index.html"), "utf8");
const script = html.match(/<script>\s*(const startupRelease[\s\S]*?)<\/script>/u)?.[1];
const release = html.match(/name="anime-startup-release" content="([^"]+)"/u)?.[1];
const verified = { release, cacheVersion:"anime-tracker-v11-" + release, verified:true };

function startWithReplies(replies, workerState = "activated") {
    let clock = 0;
    let timerId = 0;
    const timers = new Map();
    function setTimeout(callback, delay) {
        const id = ++timerId;
        timers.set(id, { id, at:clock + delay, callback });
        return id;
    }
    const messages = [];
    const status = { textContent:"" };
    const retry = { hidden:false, addEventListener() {} };
    const reloaded = [];
    const entries = new Map();
    class MessageChannel {
        constructor() {
            const port = this.port1 = { close() { this.closed = true; } };
            this.port2 = { send(data) { if (!port.closed) port.onmessage({ data }); } };
        }
    }
    const worker = {
        state:workerState, scriptURL:"https://example.test/Anime/sw.js",
        postMessage(message, [port]) {
            messages.push({ type:message.type, at:clock });
            const reply = replies.shift();
            if (reply) setTimeout(() => port.send(reply.data), reply.delay);
        }
    };
    const registration = { scope:"https://example.test/Anime/", active:worker, update:async () => {} };
    vm.runInNewContext(script, {
        AbortController, MessageChannel, URL, setTimeout, clearTimeout:id => timers.delete(id),
        performance:{ now:() => clock },
        location:{ href:registration.scope, reload:() => reloaded.push(clock) },
        sessionStorage:{ getItem:key => entries.get(key), setItem:(key, value) => entries.set(key, value) },
        document:{ querySelector:selector => ({
            'meta[name="anime-startup-release"]':{ content:release },
            "#startup-status":status, "#startup-retry":retry
        })[selector] },
        navigator:{ serviceWorker:{ getRegistration:async () => registration } }
    });
    async function advanceTo(limit) {
        const flush = () => new Promise(resolve => setImmediate(resolve));
        await flush();
        for (;;) {
            const next = [...timers.values()].sort((a, b) => a.at - b.at)[0];
            if (!next || next.at > limit) break;
            clock = next.at;
            timers.delete(next.id);
            next.callback();
            await flush();
        }
        clock = limit;
    }
    return { advanceTo, messages, reloaded, status, retry };
}

test("a healthy response slower than two seconds can still open the verified shell", async () => {
    const app = startWithReplies([{ delay:2500, data:verified }]);
    await app.advanceTo(3000);
    assert.deepEqual(app.messages, [{ type:"GET_ACTIVE_SHELL_AUDIT", at:0 }]);
    assert.deepEqual(app.reloaded, [2500]);
});

test("a missed audit retries against the same worker before opening the verified shell", async () => {
    const app = startWithReplies([null, { delay:60, data:verified }]);
    await app.advanceTo(8000);
    assert.equal(app.messages.length, 2);
    assert.ok(app.reloaded[0] > app.messages[1].at);
    assert.equal(app.retry.hidden, true);
});

test("a worker marked activating must still provide a verified audit for this tab", async () => {
    const app = startWithReplies([{ delay:250, data:verified }], "activating");
    await app.advanceTo(500);
    assert.equal(app.messages.length, 1);
    assert.deepEqual(app.reloaded, [250]);
});

test("an explicit hash or cache-version failure does not reload", async () => {
    for (const data of [{ ...verified, verified:false }, { ...verified, cacheVersion:"incorrect" }]) {
        const app = startWithReplies([{ delay:50, data }]);
        await app.advanceTo(16000);
        assert.equal(app.messages.length, 1);
        assert.deepEqual(app.reloaded, []);
        assert.match(app.status.textContent, /網站資源下載未完成/u);
    }
});

test("no result received after the total startup deadline may reload the page", async () => {
    const app = startWithReplies([null, null, null, { delay:5500, data:verified }]);
    await app.advanceTo(22000);
    assert.ok(app.messages.length > 1);
    assert.ok(app.messages.at(-1).at < 15000);
    assert.deepEqual(app.reloaded, []);
    assert.match(app.status.textContent, /網站下載逾時/u);
    assert.equal(app.retry.hidden, false);
});
