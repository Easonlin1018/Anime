(function (factory) {
    const poster = factory();
    if (typeof module === "object" && module.exports) module.exports = poster;
    else if (typeof window !== "undefined") window.LibraryYearPoster = poster;
})(function () {
    "use strict";

    const width = 1080;
    const height = 1920;
    const ink = "#181127";
    const cobalt = "#2345ef";
    const lemon = "#eaff53";
    const coral = "#ff796a";
    const paper = "#fff1d4";
    const lilac = "#c9bde4";
    const line = "#554865";
    const words = '"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", system-ui, sans-serif';
    const digits = '"Arial Black", Arial, system-ui, sans-serif';
    const groups = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });

    function count(value) {
        return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
    }

    function rect(ctx, color, x, y, w, h) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    }

    function circle(ctx, color, x, y, radius) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, 2 * Math.PI);
        ctx.fill();
    }

    function type(ctx, value, x, y, size, color, weight = 700, family = words) {
        ctx.font = `${weight} ${size}px ${family}`;
        ctx.fillStyle = color;
        ctx.fillText(value, x, y);
    }

    function number(ctx, value, x, y, size, maxWidth, color) {
        const parts = value <= Number.MAX_SAFE_INTEGER ? groups.format(value).split(",") : [];
        const label = parts.length ? parts.join(",") : value.toExponential();
        ctx.font = `900 ${size}px ${digits}`;
        const naturalWidth = ctx.measureText(label).width;

        if (naturalWidth * 60 <= maxWidth * size || parts.length < 2) {
            type(ctx, label, x, y, Math.min(size, Math.floor(size * maxWidth / naturalWidth)), color, 900, digits);
            return;
        }

        // Separate the groups onto two lines while keeping every digit.
        const half = Math.ceil(parts.length / 2);
        const first = parts.slice(0, half).join(",") + ",";
        const second = parts.slice(half).join(",");
        const largest = Math.max(ctx.measureText(first).width, ctx.measureText(second).width);
        const smaller = Math.min(62, Math.floor(size * maxWidth / largest));
        type(ctx, first, x, y - 64, smaller, color, 900, digits);
        type(ctx, second, x, y, smaller, color, 900, digits);
    }

    function orbit(ctx) {
        ctx.save();
        ctx.lineCap = "round";

        ctx.strokeStyle = "#7a8fff";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(891, 265, 171, 136, -.39, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(888, 266, 206, 178, -.39, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = lemon;
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(742, 353);
        ctx.bezierCurveTo(812, 313, 864, 265, 921, 197);
        ctx.stroke();

        ctx.strokeStyle = coral;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(789, 362);
        ctx.bezierCurveTo(859, 317, 901, 260, 932, 213);
        ctx.stroke();

        circle(ctx, lemon, 935, 174, 36);
        circle(ctx, paper, 946, 162, 13);
        circle(ctx, coral, 752, 203, 10);
        circle(ctx, paper, 992, 298, 8);
        circle(ctx, lemon, 1020, 116, 6);
        ctx.restore();
    }

    function pages(ctx) {
        // The comet trail lands at the spine of an open, rising page.
        ctx.fillStyle = coral;
        ctx.beginPath();
        ctx.moveTo(690, 613);
        ctx.quadraticCurveTo(814, 534, 894, 566);
        ctx.quadraticCurveTo(980, 511, 1080, 494);
        ctx.lineTo(1080, 657);
        ctx.quadraticCurveTo(977, 628, 894, 679);
        ctx.quadraticCurveTo(793, 633, 690, 653);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = paper;
        ctx.beginPath();
        ctx.moveTo(690, 582);
        ctx.quadraticCurveTo(814, 503, 894, 540);
        ctx.quadraticCurveTo(980, 429, 1080, 426);
        ctx.lineTo(1080, 597);
        ctx.quadraticCurveTo(981, 575, 894, 649);
        ctx.quadraticCurveTo(797, 601, 690, 626);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = ink;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(894, 541);
        ctx.lineTo(894, 647);
        ctx.moveTo(921, 580);
        ctx.quadraticCurveTo(992, 523, 1071, 516);
        ctx.moveTo(751, 577);
        ctx.quadraticCurveTo(819, 552, 860, 580);
        ctx.stroke();
    }

    function cover(ctx, year) {
        rect(ctx, cobalt, 0, 0, width, 610);
        orbit(ctx);
        pages(ctx);

        rect(ctx, lemon, 70, 72, 21, 21);
        rect(ctx, coral, 97, 72, 9, 21);
        type(ctx, "Anime Tracker", 124, 94, 54, paper, 800, digits);
        type(ctx, String(year), 64, 304, 186, lemon, 900, digits);
        type(ctx, "年度回顧", 70, 444, 112, paper, 900);
        type(ctx, "動畫與漫畫的這一年", 73, 541, 54, paper);
    }

    function metric(ctx, label, value, x, y, color, size) {
        rect(ctx, line, x, y, 434, 3);
        type(ctx, label, x, y + 62, 54, paper);
        number(ctx, value, x - 2, y + 204, size, 434, color);
    }

    function monthRow(ctx, months, key, label, color, y) {
        type(ctx, label, 70, y + 40, 44, paper);
        const maximum = Math.max(1, ...months.map(month => count(month?.[key])));
        for (let index = 0; index < 12; index++) {
            const x = 271 + index * 61;
            const value = count(months[index]?.[key]);
            rect(ctx, line, x, y + 44, 36, 3);
            if (value) {
                const bar = Math.max(5, Math.round(value / maximum * 45));
                rect(ctx, color, x, y + 45 - bar, 36, bar);
            }
        }
    }

    function rhythm(ctx, months) {
        type(ctx, "每月節奏", 70, 1324, 72, paper, 900);
        const recorded = months.some(month => count(month?.episodes) || count(month?.chapters) || count(month?.volumes));
        type(ctx, recorded ? "每列以該項高峰月為準" : "這一年還沒有觀看或閱讀紀錄", 72, 1382, 44, lilac, 600);
        monthRow(ctx, months, "episodes", "動畫集", lemon, 1414);
        monthRow(ctx, months, "chapters", "漫畫話", coral, 1502);
        monthRow(ctx, months, "volumes", "漫畫冊", paper, 1590);

        ctx.textAlign = "center";
        for (let index = 0; index < 12; index++) {
            type(ctx, String(index + 1), 289 + index * 61, 1697, 50, lilac, 700, digits);
        }
        ctx.textAlign = "start";
    }

    function draw(canvas, recap) {
        if (!Number.isSafeInteger(recap?.year) || recap.year < 1900 || recap.year > 9999) {
            throw new RangeError("回顧年份無效。");
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw Error("這個瀏覽器無法建立圖片。");

        const months = Array.isArray(recap.months) ? recap.months.slice(0, 12) : [];
        rect(ctx, ink, 0, 0, width, height);
        cover(ctx, recap.year);

        metric(ctx, "觀看集數", count(recap.episodes), 70, 722, lemon, 148);
        metric(ctx, "漫畫閱讀話數", count(recap.chapters), 576, 722, coral, 148);
        metric(ctx, "漫畫閱讀冊數", count(recap.volumes), 70, 978, paper, 131);
        metric(ctx, "觀看或閱讀日", count(recap.days), 576, 978, paper, 131);

        rhythm(ctx, months);

        rect(ctx, lemon, 70, 1760, 940, 100);
        type(ctx, "最長連續紀錄", 95, 1825, 56, ink, 800);
        const streak = count(recap.streak);
        const streakValue = streak <= Number.MAX_SAFE_INTEGER ? groups.format(streak) : streak.toExponential();
        const streakLabel = `${streakValue} 天`;
        ctx.font = `900 70px ${words}`;
        const size = Math.min(70, Math.floor(350 * 70 / ctx.measureText(streakLabel).width));
        ctx.textAlign = "right";
        type(ctx, streakLabel, 963, 1828, size, ink, 900);
        ctx.textAlign = "start";
        return canvas;
    }

    return { draw };
});
