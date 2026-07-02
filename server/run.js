import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const logPath = path.resolve(__dirname, "..", "server.runtime.log");

function log(message) {
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`, "utf-8");
}

const originalLog = console.log.bind(console);
console.log = (...args) => {
  log(args.join(" "));
  originalLog(...args);
};

process.on("uncaughtException", (error) => {
  log(`uncaughtException: ${error.stack || error.message}`);
});

process.on("unhandledRejection", (error) => {
  log(`unhandledRejection: ${error?.stack || error}`);
});

log("starting server");
await import("./index.js");
log("server module imported");
