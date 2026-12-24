import { execFile } from 'node:child_process';
import { writeFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { FilmstripFrame, VisualProgress } from './types.js';
import { locateCalibration, type StepMediaCalibration } from './stepMedia.js';

const WIDTH = 32;
const PIXELS = WIDTH * WIDTH * 3;
const MAX_FRAMES = 2400;

/** Compare recorded RGB samples to the observed final image, without inventing frames. */
export function measureVisualProgress(frames: readonly { ms: number; rgb: Uint8Array }[]): VisualProgress {
  const base: VisualProgress = { schemaVersion: 1, method: 'rgb-difference-v1', status: 'unavailable', origin: 'recording',
    reference: 'last-recorded-frame', sampleWidth: WIDTH, sampleHeight: WIDTH, noiseThreshold: 8,
    samples: [], speedIndex: null, visuallyComplete: null, durationMs: frames.at(-1)?.ms ?? 0 };
  if (frames.length < 3 || frames.length > MAX_FRAMES || frames.some((frame, index) => frame.rgb.length !== PIXELS || !Number.isFinite(frame.ms)
    || frame.ms < 0 || (index > 0 && frame.ms <= frames[index - 1].ms))) return { ...base, reason: 'At least three ordered, decoded frames are required.' };
  const final = frames.at(-1)!.rgb;
  const distances = frames.map(frame => frame.rgb.reduce((total, value, index) => total + Math.max(0, Math.abs(value - final[index]) - 8), 0) / PIXELS);
  const initial = distances[0];
  if (initial < 1) return { ...base, reason: 'Initial and final images are indistinguishable; visual progress cannot be established.' };
  let nearest = initial;
  let reversed = false;
  for (const distance of distances) {
    if (distance - nearest > Math.max(1, initial * 0.05)) reversed = true;
    nearest = Math.min(nearest, distance);
  }
  const stable = !reversed && frames.at(-1)!.ms - frames.at(-3)!.ms >= 100 && distances.slice(-3).every(value => value < Math.max(1, initial * 0.02));
  let previous = 0;
  const samples = frames.map((frame, index) => {
    previous = Math.max(previous, initial < 1 ? 100 : Math.max(0, Math.min(100, (1 - distances[index] / initial) * 100)));
    return { ms: frame.ms, percent: Math.round(previous * 100) / 100 };
  });
  let speedIndex = samples[0].ms;
  for (let i = 1; i < samples.length; i++) speedIndex += (samples[i].ms - samples[i - 1].ms) * (1 - samples[i - 1].percent / 100);
  return { ...base, status: stable ? 'ready' : 'partial', samples,
    ...(stable ? { speedIndex: Math.round(speedIndex), visuallyComplete: samples.find(sample => sample.percent >= 99)?.ms ?? null }
      : { reason: reversed ? 'Recorded visual changes reversed by more than the method tolerance; completion and Speed Index are unavailable.' : 'The final image did not settle across the last three samples; completion and Speed Index are unavailable.' }),
    cadenceMs: Math.max(...frames.slice(1).map((frame, index) => frame.ms - frames[index].ms)) };
}

/** Decode a bounded existing filmstrip after capture; no page work is added to native timings. */
export async function writeVisualProgress(directory: string, frames: readonly Pick<FilmstripFrame, 'ms' | 'filename'>[], origin: VisualProgress['origin'] = 'recording', uncertaintyMs?: number): Promise<VisualProgress> {
  let result: VisualProgress;
  try {
    if (frames.length < 3 || frames.length > MAX_FRAMES) throw new Error('Filmstrip is missing or exceeds the visual processor frame budget.');
    const first = path.basename(frames[0].filename);
    const match = /^(.*?)(\d+)(\.(?:jpg|png))$/.exec(first);
    if (!match) throw new Error('Filmstrip does not use a supported sequential image format.');
    if (!frames.every((frame, index) => path.dirname(frame.filename) === path.dirname(frames[0].filename)
      && path.basename(frame.filename) === `${match[1]}${String(Number(match[2]) + index).padStart(match[2].length, '0')}${match[3]}`)) {
      throw new Error('Retained frame filenames are not a contiguous sequence.');
    }
    const source = path.join(directory, path.dirname(frames[0].filename), `${match[1]}%0${match[2].length}d${match[3]}`);
    const rgb = await new Promise<Buffer>((resolve, reject) => execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-threads', '1',
      '-start_number', String(Number(match[2])), '-i', source, '-frames:v', String(frames.length), '-vf', `scale=${WIDTH}:${WIDTH}:flags=area`,
      '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], { encoding: 'buffer', timeout: 30000, killSignal: 'SIGKILL', maxBuffer: MAX_FRAMES * PIXELS + PIXELS },
    (error, stdout) => error ? reject(error) : resolve(stdout)));
    if (rgb.length !== frames.length * PIXELS) throw new Error('Decoded frame count does not match retained frame timestamps.');
    result = measureVisualProgress(frames.map((frame, index) => ({ ms: frame.ms, rgb: rgb.subarray(index * PIXELS, (index + 1) * PIXELS) })));
  } catch {
    result = { schemaVersion: 1, method: 'rgb-difference-v1', status: 'unavailable', origin, reason: 'Recorded frames could not be processed within the visual budget.',
      reference: 'last-recorded-frame', sampleWidth: WIDTH, sampleHeight: WIDTH, noiseThreshold: 8,
      samples: [], speedIndex: null, visuallyComplete: null, durationMs: frames.at(-1)?.ms ?? 0 };
  }
  result.origin = origin;
  if (Number.isFinite(uncertaintyMs)) result.alignmentUncertaintyMs = uncertaintyMs;
  writeFileSync(path.join(directory, 'visual-progress.json'), JSON.stringify(result), { mode: 0o600 });
  return result;
}

/** Remove the measured calibration preface and establish a real navigation-zero recording. */
export async function alignNavigationRecording(video: string, temporaryDirectory: string, calibration: StepMediaCalibration, navigationOffsetMs: number, durationMs: number): Promise<number | null> {
  const temporary = path.join(temporaryDirectory, 'navigation-video.webm');
  try {
    const alignment = await locateCalibration(video, calibration);
    const startMs = navigationOffsetMs + alignment.offsetMs;
    if (!Number.isFinite(startMs) || startMs < 0 || durationMs <= 0 || durationMs > 300000) return null;
    await new Promise<void>((resolve, reject) => execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-threads', '1', '-ss', String(startMs / 1000),
      '-i', video, '-t', String(durationMs / 1000), '-map', '0:v:0', '-an', '-vf', 'setpts=PTS-STARTPTS', '-c:v', 'libvpx', '-deadline', 'realtime',
      '-cpu-used', '8', '-threads', '1', '-b:v', '1200k', '-fs', String(20 * 1024 * 1024), '-y', temporary],
    { timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 }, error => error ? reject(error) : resolve()));
    renameSync(temporary, video);
    return alignment.uncertaintyMs;
  } catch { return null; }
  finally { rmSync(temporary, { force: true }); }
}
