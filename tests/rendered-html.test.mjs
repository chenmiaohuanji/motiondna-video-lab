import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("ships the MotionDNA product without runtime CDN dependencies", async () => {
  const [page, layout, app, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/motion-dna-app.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(app, /MotionDNA/);
  assert.match(app, /上传一段参考视频/);
  assert.match(app, /查看演示项目/);
  assert.doesNotMatch(`${page}${layout}${app}${css}`, /next\/font|@import\s+url|src=["']https?:\/\//);
  assert.doesNotMatch(`${page}${layout}${app}${css}`, /codex-preview|Your site is taking shape|react-loading-skeleton/);
});

test("declares the complete video adapter contract", async () => {
  const source = await readFile(new URL("../lib/video-model-adapter.ts", import.meta.url), "utf8");
  for (const method of [
    "textToVideo",
    "imageToVideo",
    "startEndFrameVideo",
    "extendVideo",
    "getTaskStatus",
    "cancelTask",
    "downloadResult",
  ]) {
    assert.match(source, new RegExp(`\\b${method}\\b`));
  }
  assert.match(source, /class MockVideoAdapter/);
});

test("keeps secrets out of source and documents optional environment keys", async () => {
  const [envExample, adapter] = await Promise.all([
    readFile(new URL("../.env.example", import.meta.url), "utf8"),
    readFile(new URL("../lib/video-model-adapter.ts", import.meta.url), "utf8"),
  ]);
  assert.match(envExample, /KLING_API_KEY=/);
  assert.match(envExample, /GOOGLE_VEO_API_KEY=/);
  assert.doesNotMatch(adapter, /sk-[A-Za-z0-9]{20,}/);
});
