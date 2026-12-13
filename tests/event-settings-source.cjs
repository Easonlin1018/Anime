"use strict";

const assert = require("node:assert/strict");

module.exports = function eventSettingsSource(html) {
    const start = html.indexOf("const EVENT_PREFS_KEY");
    const end = html.indexOf("let eventPrefs",start);
    assert.ok(start !== -1 && end > start, "Missing production event settings helpers");
    const source = html.slice(start,end);
    return source.replace(/^const (EVENT_\w+_KEY) = (.+);$/gm,
        (_,name,literal) => "globalThis." + name + " ??= " + literal + ";");
};
