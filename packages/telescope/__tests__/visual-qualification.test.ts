import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { measureVisualProgress, writeVisualProgress } from '../src/visualMetrics.js';

const rgb = (value: number) => new Uint8Array(32 * 32 * 3).fill(value);
const series = (values: number[], times = values.map((_, index) => index * 100)) => values.map((value, index) => ({ms: times[index], rgb: rgb(value)}));

it('withholds completion for identical endpoints, sampled animation/video reversals and unstable final images', () => {
  for (const values of [[0,0,0], [0,255,0], [0,255,0,255,255,255], [0,128,255]]) {
    const result = measureVisualProgress(series(values));
    expect(result.status).not.toBe('ready');
    expect(result.speedIndex).toBeNull();
    expect(result.visuallyComplete).toBeNull();
  }
});

it('retains actual late/gapped timestamps and qualifies completion only after observed settling', () => {
  const result = measureVisualProgress(series([0,128,255,255,255],[200,1000,2500,2600,2700]));
  expect(result.status).toBe('ready');
  expect(result.visuallyComplete).toBe(2500);
  expect(result.samples.map(value => value.ms)).toEqual([200,1000,2500,2600,2700]);
  expect(result.cadenceMs).toBe(1500);
  expect(result.speedIndex).toBeGreaterThan(1700);
  expect(result.method).toBe('rgb-difference-v1');
});

it('compares spatial RGB samples, respects noise tolerance, and rejects invalid frame budgets/order/shapes', () => {
  const left = rgb(0), right = rgb(0);
  for(let row=0;row<32;row++) for(let col=0;col<16;col++) for(let channel=0;channel<3;channel++) {
    left[(row*32+col)*3+channel]=255;
    right[(row*32+col+16)*3+channel]=255;
  }
  const result=measureVisualProgress([{ms:0,rgb:left},{ms:100,rgb:right},{ms:200,rgb:right},{ms:300,rgb:right}]);
  expect(result.samples[0].percent).toBe(0);
  expect(result.status).toBe('ready');
  expect(measureVisualProgress(series([0,4,8])).status).toBe('unavailable');
  for(const frames of [series([0,255,255],[0,0,100]), series([0,255,255],[0,100,NaN]),
    [{ms:0,rgb:new Uint8Array(3)},...series([128,255],[100,200])], series(Array.from({length:2401},()=>255))]) {
    expect(measureVisualProgress(frames).status).toBe('unavailable');
  }
});

it('decodes actual retained frames and rejects gaps/reordering instead of pairing different images with timestamps', async () => {
  const directory=await mkdtemp(path.join(tmpdir(),'cbt-visual-qualification-'));
  try {
    const input=path.join(directory,'pixels.rgb');
    await writeFile(input,Buffer.concat(series([0,128,255,255,255]).map(value=>value.rgb)));
    await promisify(execFile)('ffmpeg',['-hide_banner','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s','32x32','-r','10','-i',input,'-frames:v','5','-threads','1',path.join(directory,'frame%04d.png')]);
    const frames=Array.from({length:5},(_,index)=>({ms:index*100,filename:`frame${String(index+1).padStart(4,'0')}.png`}));
    expect((await writeVisualProgress(directory,frames,'navigation')).status).toBe('ready');
    const gap=await writeVisualProgress(directory,[frames[0],...frames.slice(2)],'navigation');
    expect(gap.status).toBe('unavailable');
    expect(gap.samples).toEqual([]);
    expect((await writeVisualProgress(directory,[frames[1],frames[0],...frames.slice(2)])).status).toBe('unavailable');
    await rm(path.join(directory,frames[1].filename));
    expect((await writeVisualProgress(directory,frames)).status).toBe('unavailable');
    expect(JSON.parse(await readFile(path.join(directory,'visual-progress.json'),'utf8')).speedIndex).toBeNull();
  } finally { await rm(directory,{recursive:true,force:true}); }
},30000);
