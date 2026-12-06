import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, rm, readdir, stat, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { env } from "../config/env";
import {
  getStorage,
  manifestKey,
  processedPrefix,
  videoThumbnailKey,
  type Storage,
} from "../lib/storage";

const run = promisify(execFile);

/**
 * FFmpeg/HLS processing pipeline (M4).
 *
 * Runs inside the video worker process only — never in the API request path.
 * One rendition ladder step at a time, threads capped (Hostinger KVM2:
 * 2 vCPU / 8 GB): encoding cannot starve the API or eat RAM. The original
 * lives in R2 and is streamed down to a temp dir that is deleted in `finally`
 * on success AND failure, so the VPS disk never accumulates videos.
 */

const FFMPEG = env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = env.FFPROBE_PATH || "ffprobe";

// Encoding bounds: 2 threads keeps 2 vCPU responsive; veryfast is the usual
// speed/quality tradeoff for VOD on small hosts.
const FFMPEG_THREADS = "2";

/** Max renditions per video — CPU budget of the KVM2 box. */
const MAX_RENDITIONS = 3; // shortcut: raise when encoding hardware grows
const STANDARD_HEIGHTS = [240, 360, 480, 720, 1080];

export interface ProcessResult {
  manifestKey: string;
  thumbnailKey: string;
  durationSeconds: number;
  width: number;
  height: number;
  resolutions: number[];
}

interface ProbeStream {
  codec_type?: string;
  width?: number;
  height?: number;
  duration?: string;
}
interface ProbeOutput {
  format?: { duration?: string };
  streams?: ProbeStream[];
}

/** Height ladder: never upscale, never exceed the source, ≤ MAX_RENDITIONS. */
export function chooseRenditions(sourceHeight: number): number[] {
  const picked = new Set<number>();
  if (sourceHeight <= Math.max(...STANDARD_HEIGHTS)) picked.add(sourceHeight);
  for (const h of [...STANDARD_HEIGHTS].reverse()) {
    if (picked.size >= MAX_RENDITIONS) break;
    if (h < sourceHeight) picked.add(h);
  }
  if (picked.size === 0) picked.add(sourceHeight);
  return [...picked].sort((a, b) => a - b);
}

async function ffprobe(file: string): Promise<{
  durationSeconds: number;
  width: number;
  height: number;
  hasAudio: boolean;
}> {
  const { stdout } = await run(FFPROBE, [
    "-v", "error",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    file,
  ], { maxBuffer: 4 * 1024 * 1024, timeout: 60_000 });
  const probe = JSON.parse(stdout) as ProbeOutput;
  const video = probe.streams?.find((s) => s.codec_type === "video");
  const hasAudio = Boolean(probe.streams?.some((s) => s.codec_type === "audio"));
  if (!video || !video.width || !video.height) {
    throw new Error("no_video_stream");
  }
  const duration = Number(probe.format?.duration ?? video.duration ?? 0);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("invalid_duration");
  }
  return {
    durationSeconds: Math.round(duration),
    width: video.width,
    height: video.height,
    hasAudio,
  };
}

async function encodeRendition(
  src: string,
  outDir: string,
  height: number,
  hasAudio: boolean,
): Promise<void> {
  const args = [
    "-y",
    "-v", "error",
    "-threads", FFMPEG_THREADS,
    "-i", src,
    "-vf", `scale=-2:${height}`,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "23",
    "-pix_fmt", "yuv420p",
  ];
  if (hasAudio) {
    args.push("-c:a", "aac", "-b:a", "128k");
  } else {
    args.push("-an");
  }
  args.push(
    "-f", "hls",
    "-hls_time", "4",
    "-hls_playlist_type", "vod",
    "-hls_list_size", "0",
    "-hls_segment_filename", path.join(outDir, "seg_%03d.ts"),
    path.join(outDir, "index.m3u8"),
  );
  await run(FFMPEG, args, { maxBuffer: 8 * 1024 * 1024, timeout: 30 * 60 * 1000 });
}

/** A variant is only publishable if its playlist and segments really exist. */
async function validateRendition(outDir: string): Promise<number> {
  const playlist = await readFile(path.join(outDir, "index.m3u8"), "utf8");
  if (!playlist.includes("#EXTINF")) throw new Error("hls_playlist_invalid");
  const segments = (await readdir(outDir)).filter((f) => f.endsWith(".ts"));
  if (segments.length === 0) throw new Error("hls_no_segments");
  for (const seg of segments) {
    const s = await stat(path.join(outDir, seg));
    if (s.size === 0) throw new Error("hls_empty_segment");
  }
  return segments.length;
}

/**
 * Downloads the original from storage, runs FFmpeg, validates the HLS output,
 * uploads playlists/segments/thumbnail, and cleans the temp dir.
 * Throws on any validation failure — the caller marks the job failed.
 */
export async function processVideo(
  lessonId: string,
  originalKey: string,
  storage: Storage = getStorage(),
): Promise<ProcessResult> {
  const tmp = await mkdtemp(path.join(tmpdir(), "saqr-video-"));
  try {
    const ext = originalKey.split(".").pop()?.toLowerCase() || "mp4";
    const src = path.join(tmp, `original.${ext}`);
    await storage.getObjectToFile(originalKey, src);

    const probe = await ffprobe(src);
    const renditions = chooseRenditions(probe.height);

    // Encode one rendition at a time — bounded CPU/RAM on the 2-vCPU VPS.
    const encoded: Array<{ height: number; width: number }> = [];
    for (const height of renditions) {
      const outDir = path.join(tmp, `${height}p`);
      await mkdir(outDir, { recursive: true });
      await encodeRendition(src, outDir, height, probe.hasAudio);
      await validateRendition(outDir);
      encoded.push({
        height,
        width: Math.round((probe.width * height) / probe.height / 2) * 2,
      });
    }

    // Thumbnail: one representative frame (half-way in, ≤720p).
    const thumbSrc = path.join(tmp, "thumb.jpg");
    const seek = String(Math.max(0, Math.min(2, probe.durationSeconds / 2)));
    const thumbArgs = ["-y", "-v", "error", "-ss", seek, "-i", src];
    if (probe.height > 720) thumbArgs.push("-vf", "scale=-2:720");
    thumbArgs.push("-frames:v", "1", thumbSrc);
    await run(FFMPEG, thumbArgs, { maxBuffer: 4 * 1024 * 1024, timeout: 60_000 });

    // Build + write the master playlist locally, then upload everything.
    const masterLines = ["#EXTM3U", "#EXT-X-VERSION:3"];
    for (const r of encoded) {
      // Rough bandwidth hint for player selection (bits/pixel heuristic).
      const bandwidth = r.width * r.height * 4;
      masterLines.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${r.width}x${r.height}`,
        `${r.height}p/index.m3u8`,
      );
    }
    const masterPath = path.join(tmp, "master.m3u8");
    await writeFile(masterPath, `${masterLines.join("\n")}\n`);

    const prefix = processedPrefix(lessonId);
    for (const r of encoded) {
      const outDir = path.join(tmp, `${r.height}p`);
      for (const file of await readdir(outDir)) {
        const type = file.endsWith(".m3u8")
          ? "application/vnd.apple.mpegurl"
          : "video/mp2t";
        await storage.putFile(`${prefix}${r.height}p/${file}`, path.join(outDir, file), type);
      }
    }
    await storage.putFile(manifestKey(lessonId), masterPath, "application/vnd.apple.mpegurl");
    const thumbKey = videoThumbnailKey(lessonId);
    await storage.putFile(thumbKey, thumbSrc, "image/jpeg");

    return {
      manifestKey: manifestKey(lessonId),
      thumbnailKey: thumbKey,
      durationSeconds: probe.durationSeconds,
      width: probe.width,
      height: probe.height,
      resolutions: encoded.map((r) => r.height),
    };
  } finally {
    // Temp cleanup on BOTH paths: a failed encode must not fill the disk.
    await rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
