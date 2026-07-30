import { execFile } from "node:child_process";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import path from "node:path";

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(root, "outputs");
const bundlePath = path.join(outputDir, ".motiondna-offline.js");
const outputPath = path.join(outputDir, "MotionDNA-offline.html");

await mkdir(outputDir, { recursive: true });
await execFileAsync(path.join(root, "node_modules/.bin/esbuild"), [
  path.join(root, "scripts/offline-entry.tsx"),
  "--bundle",
  "--format=iife",
  "--platform=browser",
  "--target=es2020",
  "--minify",
  `--outfile=${bundlePath}`,
]);

const [bundleSource, cssSource] = await Promise.all([
  readFile(bundlePath, "utf8"),
  readFile(path.join(root, "app/globals.css"), "utf8"),
]);

const css = cssSource
  .replace(/^@import\s+"tailwindcss";\s*/m, "")
  .replace(/<\/style/gi, "<\\/style");
const script = bundleSource.replace(/<\/script/gi, "<\\/script");

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>MotionDNA 视频风格实验室（离线版）</title>
  <style>${css}</style>
</head>
<body>
  <div id="motiondna-root"></div>
  <script>${script}</script>
</body>
</html>`;

await writeFile(outputPath, html);
await unlink(bundlePath);
console.log(outputPath);
