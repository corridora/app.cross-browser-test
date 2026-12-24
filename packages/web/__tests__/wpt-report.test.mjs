import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadReportArtifacts} from '../(app)/product/telescope/report/data.ts';
const baseUrl='/capture/';const result={id:'wpt_fixture',name:'WPT fixture',url:'https://example.test/',browser:'Chrome',capturedAt:'2026-12-23T00:00:00Z',metrics:{}};
test("WPT reports load explicit variable frame clocks and private traces without inventing frame rate or native media alignment", async t => {
  const {captureFor,captureHasAlignedMedia}=await import('../(app)/product/telescope/report/data.ts');
  const media={version:1,source:'webpagetest',conversionRevision:2,status:'partial',clock:'wpt-reported-step',alignment:'wpt-reported-step',frames:[{path:'filmstrip/wpt_0000.jpg',ms:120,percent:25},{path:'filmstrip/wpt_0001.jpg',ms:900,percent:100}],video:{path:'wpt-video.mp4',mime:'video/mp4',alignment:'unavailable'},warnings:['Independent video']};
  const trace={version:1,source:'webpagetest',conversionRevision:2,status:'partial',clock:'recorded-navigation',events:[{id:1,name:'layout',ms:120,durationMs:20}],dropped:0,warnings:[]};
  const calls=[];t.mock.method(globalThis,'fetch',async url=>{calls.push(url);return Response.json(url.endsWith('/imported-media.json')?media:trace);});
  const imported={...result,artifactSource:{baseUrl,files:['imported-media.json','imported-trace.json','wpt-video.mp4',...media.frames.map(frame=>frame.path)]}};
  const loaded=await loadReportArtifacts(imported,null,new AbortController().signal);
  const capture=captureFor(imported,loaded,null);
  assert.deepEqual(capture.frames.map(frame=>[frame.ms,frame.completeness]),[[120,25],[900,100]]);assert.equal(capture.videoMime,'video/mp4');assert.equal(capture.importedMedia.video.alignment,'unavailable');assert.equal(captureHasAlignedMedia(capture),true);assert.equal(capture.importedTrace.events[0].name,'layout');assert.equal(capture.config,null);
  assert.equal(calls.length,2);assert.doesNotMatch(capture.warnings.join(' '),/frame rate/);
  assert.equal(captureHasAlignedMedia({...capture,importedMedia:{...media,clock:'wpt-video',alignment:'unavailable'}}),false);
});
