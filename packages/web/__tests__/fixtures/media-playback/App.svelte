<script>
  import HarMediaComparison from '@corridora/design-system/components/HarMediaComparison.svelte';
  import HarMediaWaterfall from '@corridora/design-system/components/HarMediaWaterfall.svelte';
  let generation = $state(0);
  let mode = $state('single');
  const src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="blue"/></svg>');
  const frames = Array.from({length:2400},(_,index)=>({ms:index*100,src}));
  const origin = '2026-12-23T00:00:00Z';
  const har = {log:{version:'1.2',creator:{name:'Synthetic fixture',version:'1'},pages:[{id:'page',startedDateTime:origin,title:'Synthetic fixture',pageTimings:{}}],entries:Array.from({length:1000},(_,index)=>({pageref:'page',startedDateTime:new Date(Date.parse(origin)+index*100).toISOString(),time:1000,request:{method:'GET',url:`https://example.test/${index}`,httpVersion:'HTTP/2',headers:[],cookies:[],queryString:[],headersSize:-1,bodySize:0},response:{status:200,statusText:'OK',httpVersion:'HTTP/2',headers:[],cookies:[],content:{size:0,mimeType:'text/plain'},redirectURL:'',headersSize:-1,bodySize:0},cache:{},timings:{send:0,wait:1000,receive:0}}))}};
  const selectedHar = $derived({...har, log:{...har.log, creator:{name:'Synthetic fixture replacement',version:String(generation)}}});
</script>
<p>Synthetic local media qualification fixture. No measured page performance is claimed.</p>
<button onclick={()=>generation++}>Replace capture</button>
<button onclick={()=>{mode=mode==='single'?'comparison':'single';generation++;}}>Switch view</button>
<output aria-label="Capture generation">{generation}</output>
{#if mode === 'single'}
  <HarMediaWaterfall har={selectedHar} {frames} captureKey={`single:${generation}`} videoSrc="/recording.webm" expanded milestones={[{label:'FCP',ms:500}]}/>
{:else}
  <HarMediaComparison captures={[
    {key:`a:${generation}`,label:'Short recording',frames:frames.slice(0,21),videoSrc:'/recording.webm',durationMs:2000},
    {key:`b:${generation}`,label:'Long filmstrip',frames:frames.slice(0,36),durationMs:3500},
  ]}/>
{/if}
