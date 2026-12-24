import { createServer } from 'node:http';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import playwright from 'playwright';
import { BrowserSecurityCollector } from '../dist/src/browserSecurity.js';
import { readBrowserSecurityOptions } from '../dist/src/captureObservations.js';

// Qualification fixture only: no production submissions, remote targets or publication.
const options=readBrowserSecurityOptions(JSON.parse(process.env.CBT_SECURITY_BENCH_OPTIONS??'true'));
if(options===null||options===false)throw new Error('Choose valid passive security selections.');
const server=createServer((_request,response)=>{
  response.setHeader('content-type','text/html');
  response.setHeader('content-security-policy',"script-src 'unsafe-inline'; frame-ancestors 'none'");
  response.end(`<!doctype html><main>${'<p>Controlled fixture row</p>'.repeat(1500)}</main><button>Work</button><script>document.querySelector('button').onclick=()=>{const end=performance.now()+24;while(performance.now()<end){};};</script>`);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
let browser;
const rows=[];
try {
  browser=await playwright.chromium.launch({channel:'chrome',headless:true});
  for(let pair=0;pair<3;pair++)for(const enabled of pair%2?[true,false]:[false,true]){
    const context=await browser.newContext(),page=await context.newPage(),collector=enabled?new BrowserSecurityCollector([],options):null;
    try {
      const setup=performance.now();await collector?.start(context,page);const setupMs=performance.now()-setup;
      const start=performance.now();await page.goto(`http://127.0.0.1:${server.address().port}/`);
      for(let input=0;input<10;input++)await page.getByRole('button',{name:'Work'}).click();
      await page.goto(`http://127.0.0.1:${server.address().port}/next`);await page.waitForTimeout(100);
      const elapsedMs=performance.now()-start,finalStart=performance.now(),data=await collector?.stop(),finalizeMs=performance.now()-finalStart;
      rows.push({pair:pair+1,enabled,setupMs,elapsedMs,finalizeMs,headerReadMs:data?.overhead?.headerReadMs??0,analysisMs:data?.overhead?.analysisMs??0,snapshotMs:data?.overhead?.snapshotMs??0,navigations:data?.navigations??0,findings:data?.findings.length??0,bytes:data?Buffer.byteLength(JSON.stringify(data)):0,dropped:data?.dropped??0});
    }finally{await context.close();}
  }
  const median=enabled=>rows.filter(row=>row.enabled===enabled).map(row=>row.elapsedMs).sort((a,b)=>a-b)[1];
  process.stdout.write(`${JSON.stringify({kind:'local-passive-security-qualification',browser:browser.version(),node:process.version,platform:process.platform,architecture:process.arch,rows,medianElapsedMs:{off:median(false),on:median(true)},limitations:'Three local pairs do not establish fleet overhead or default-on policy. Native elapsed and post-measurement finalization are separate; collector accounting is not page slowdown and is never subtracted.'},null,2)}\n`);
}finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
