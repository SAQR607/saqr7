import "../test/setup"; // MUST be first: validates env before config/env.ts is imported
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { FakeStorage } from "../test/FakeStorage";
import { chooseRenditions, processVideo } from "../lib/process-video";
import { processedPrefix, manifestKey } from "../lib/storage";

/**
 * REAL FFmpeg end-to-end test: generates a short synthetic video, runs the
 * actual encode/HLS/validation/upload pipeline against the in-memory storage
 * double, and asserts the produced assets. Storage-side verification is
 * FakeStorage — live R2 remains an external blocker (documented).
 */

function hasFfmpeg(): boolean {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const ffmpegAvailable = hasFfmpeg();

/** Generates a real 2-second 320x240 H.264+AAC MP4 with FFmpeg's lavfi. */
async function generateTestVideo(dir: string): Promise<string> {
  const file = path.join(dir, "source.mp4");
  execFileSync(
    "ffmpeg",
    [
      "-y", "-v", "error",
      "-f", "lavfi", "-i", "testsrc2=duration=2:size=320x240:rate=15",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
      "-c:a", "aac", "-shortest",
      file,
    ],
    { stdio: "ignore", timeout: 60_000 },
  );
  return file;
}

test("chooseRenditions never upscales and caps at 3 renditions", () => {
  // 1440p source → no 1440 rendition (≤1080 cap), 3 steps below it.
  assert.deepEqual(chooseRenditions(1440), [480, 720, 1080]);
  // 720p source → includes the source height + two lower steps.
  assert.deepEqual(chooseRenditions(720), [360, 480, 720]);
  // Tiny source → only itself (never upscale).
  assert.deepEqual(chooseRenditions(200), [200]);
  assert.deepEqual(chooseRenditions(240), [240]);
  // Standard 1080p.
  assert.deepEqual(chooseRenditions(1080), [480, 720, 1080]);
});

test(
  "real FFmpeg pipeline produces validated HLS assets and a thumbnail",
  { skip: !ffmpegAvailable ? "ffmpeg/ffprobe not installed" : false },
  async () => {
    const storage = new FakeStorage();
    const workDir = await mkdtemp(path.join(tmpdir(), "saqr-ff-test-"));
    try {
      const source = await generateTestVideo(workDir);
      const lessonId = "11111111-2222-4333-8444-555555555555";
      const originalKey = `originals/${lessonId}/src.mp4`;
      await storage.putFile(originalKey, source, "video/mp4");

      const before = (await readdir(tmpdir())).filter((d) =>
        d.startsWith("saqr-video-"),
      );

      const result = await processVideo(lessonId, originalKey, storage);

      // Metadata extracted from the REAL file.
      assert.equal(result.durationSeconds, 2);
      assert.equal(result.width, 320);
      assert.equal(result.height, 240);
      assert.deepEqual(result.resolutions, [240], "no upscale of a 240p source");

      // Master playlist + variant + segments + thumbnail all in storage.
      const master = storage.text(manifestKey(lessonId));
      assert.match(master, /#EXTM3U/);
      assert.match(master, /RESOLUTION=320x240/);
      assert.match(master, /240p\/index\.m3u8/);
      assert.ok(!master.includes("http"), "no external/credential URLs in playlists");

      const prefix = processedPrefix(lessonId);
      const variant = storage.text(`${prefix}240p/index.m3u8`);
      assert.match(variant, /#EXTINF/);
      const segmentKey = `${prefix}240p/seg_000.ts`;
      const segment = await storage.headObject(segmentKey);
      assert.ok(segment && segment.size > 0, "first segment exists and is non-empty");

      const thumbKey = result.thumbnailKey;
      assert.match(thumbKey, /^thumbnails\//);
      const thumb = await storage.headObject(thumbKey);
      assert.ok(thumb && thumb.size > 0, "thumbnail uploaded");

      // Temp dirs cleaned up on success.
      const after = (await readdir(tmpdir())).filter((d) => d.startsWith("saqr-video-"));
      assert.deepEqual(after.filter((d) => !before.includes(d)), [], "temp dir removed");
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  },
);

test(
  "corrupt input fails the pipeline and still cleans temp files",
  { skip: !ffmpegAvailable ? "ffmpeg/ffprobe not installed" : false },
  async () => {
    const storage = new FakeStorage();
    const lessonId = "66666666-7777-4888-9999-000000000000";
    const key = `originals/${lessonId}/bad.mp4`;
    // Not a video at all — ffprobe must reject it.
    await storage.putObject(key, "this is definitely not a video file", "video/mp4");

    const before = (await readdir(tmpdir())).filter((d) => d.startsWith("saqr-video-"));
    await assert.rejects(() => processVideo(lessonId, key, storage));

    const after = (await readdir(tmpdir())).filter((d) => d.startsWith("saqr-video-"));
    assert.deepEqual(
      after.filter((d) => !before.includes(d)),
      [],
      "failed run must not leave temp dirs behind",
    );
    // Nothing was published for the failed job.
    assert.equal(storage.objects.has(manifestKey(lessonId)), false);
  },
);

test("missing original in storage fails cleanly", async () => {
  const storage = new FakeStorage();
  await assert.rejects(
    () => processVideo("00000000-0000-4000-8000-000000000000", "originals/x/none.mp4", storage),
    /object_not_found|not_found/,
  );
});
