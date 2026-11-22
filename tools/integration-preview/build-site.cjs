"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { buildPreview, respond } = require("./serve.cjs");

const target = process.argv[2];
if (!target || !path.isAbsolute(target)) throw Error("Expected an absolute Sites checkout path.");
const directory = path.join(path.resolve(target),"dist","server");
const preview = buildPreview();
const moduleSource = `const preview = ${JSON.stringify(preview)};
const respond = ${respond.toString()};
export default {
    fetch(request) {
        const { status, headers, body } = respond(preview,request.method,new URL(request.url));
        return new Response(body,{status,headers});
    }
};\n`;
fs.mkdirSync(directory,{recursive:true});
fs.writeFileSync(path.join(directory,"index.js"),moduleSource);
fs.writeFileSync(path.join(target,"package.json"),'{"private":true,"type":"module"}\n');
console.log(JSON.stringify({revision:preview.revision,release:preview.release,routes:Object.keys(preview.files).length}));
