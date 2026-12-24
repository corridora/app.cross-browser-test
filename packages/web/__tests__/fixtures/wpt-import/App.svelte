<script>
  import ReportMedia from '../../../(app)/product/telescope/report/ReportMedia.svelte';
  import ReportMetrics from '../../../(app)/product/telescope/report/ReportMetrics.svelte';
  import HarMediaWaterfall from '@corridora/design-system/components/HarMediaWaterfall.svelte';
  import { captureFor,captureHasAlignedMedia } from '../../../(app)/product/telescope/report/data.ts';
  const media={version:1,source:'webpagetest',conversionRevision:2,status:'partial',clock:'wpt-reported-step',alignment:'wpt-reported-step',frames:[{path:'filmstrip/wpt_0000.jpg',ms:120,percent:25},{path:'filmstrip/wpt_0001.jpg',ms:900,percent:100}],video:{path:'wpt-video.mp4',mime:'video/mp4',alignment:'unavailable'},warnings:['Unverified rendered-video offset; independent playback.']};
  const result={id:'owned_wpt_fixture',url:'https://example.test/',sample:false};
  const artifacts={importedMedia:media,importedTrace:{version:1,source:'webpagetest',conversionRevision:2,status:'partial',clock:'recorded-navigation',events:[{id:1,name:'layout',ms:120,durationMs:20}],dropped:0,warnings:[]},frames:media.frames.map(frame=>({filename:`/frame-${frame.ms}.svg`,src:`/frame-${frame.ms}.svg`,ms:frame.ms,completeness:frame.percent})),video:'/wpt-video.mp4',videoMime:'video/mp4',warnings:media.warnings};
  let capture=$state(captureFor(result,artifacts,null));
</script>
<p>Owned synthetic, silent WPT media fixture.</p>
<ReportMedia {capture}/>
<ReportMetrics {capture} detailed/>
<HarMediaWaterfall frames={capture.frames.map(frame=>({src:frame.src,ms:frame.ms,completeness:frame.completeness}))} videoSrc={capture.importedMedia?null:capture.video} mediaAligned={captureHasAlignedMedia(capture)} expanded/>
