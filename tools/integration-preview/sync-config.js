"use strict";

// The real App is served with a separate origin, no account configuration,
// and a CSP denying all connect requests. Show the boundary in the App.
document.addEventListener("DOMContentLoaded", () => {
    const banner = document.createElement("p");
    banner.id = "integration-preview-banner";
    banner.textContent = "整合驗收副本 · 資料只保存在這個裝置的瀏覽器";
    banner.style.cssText = "width:100%;max-width:620px;margin:0 auto 1rem;padding:.65rem;text-align:center;background:#1e3a54;color:#e0f2fe;border-radius:.5rem";
    document.body.prepend(banner);
});
