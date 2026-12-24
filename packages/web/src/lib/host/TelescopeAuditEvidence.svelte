<script lang="ts">
  import {onDestroy} from 'svelte';
  import AuditEvidence from '@corridora/design-system/components/LighthouseAuditDetails.svelte';
  import {readLighthouseAuditDetails} from '@corridora/design-system/lighthouse-audit';
  let {href=null,active=true}:{href?:string|null;active?:boolean}=$props();
  let data=$state<ReturnType<typeof readLighthouseAuditDetails>>(null),loading=$state(false),error=$state('');
  let controller:AbortController|undefined;let loadedHref=$state<string|null>(null);
  $effect(()=>{href;active;controller?.abort();data=null;loadedHref=null;loading=false;error='';});
  onDestroy(()=>controller?.abort());
  async function load(){
    if(!href||!active||loading)return;const current=new AbortController();controller=current;const key=href;loading=true;error='';
    try{const response=await fetch(key,{signal:AbortSignal.any([current.signal,AbortSignal.timeout(15000)]),credentials:'same-origin',redirect:'error',cache:'no-store'});
      if(!response.ok)throw new Error();
      const reader=response.body?.getReader();if(!reader)throw new Error();
      const chunks:Uint8Array[]=[];let bytes=0;while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>4*1024*1024){await reader.cancel();throw new Error();}chunks.push(next.value);}
      const joined=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.length;}
      const value=readLighthouseAuditDetails(JSON.parse(new TextDecoder().decode(joined)));
      if(!value)throw new Error();if(current.signal.aborted||href!==key)return;loadedHref=key;data=value;
    }catch{if(!current.signal.aborted){data=null;error='Private audit evidence is unavailable or access has changed. Reload the report before retrying.';}}
    finally{if(controller===current)loading=false;}
  }
</script>
<AuditEvidence data={active&&loadedHref===href?data:null} available={!!href&&active} {loading} {error} onload={()=>void load()}/>
