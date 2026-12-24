import { readBrowserTimings } from './telescope-observations.ts';

/** Explicitly illustrative report data; never substituted into stored captures. */
export function illustrativeNativeTimings(epoch:number,mapped=true) {
  const document={id:'d1',context:'main-document',contextId:'f1',initialVisibility:'visible',initialPrerendering:false,late:false,timeOrigin:epoch,supported:['paint','event','longtask','long-animation-frame','resource','soft-navigation','interaction-contentful-paint'],enabled:['paint','event','longtask','long-animation-frame','resource','soft-navigation','interaction-contentful-paint','lifecycle'],failed:[],interactionCount:60,endTime:3000,dropped:0,browserDropped:0,clockMapping:mapped?'bracketed':'epoch-only',clockOffsetMs:0,clockUncertaintyMs:1,modules:[{name:'container',status:'unsupported',count:0,dropped:0}],observerMs:2,callbacks:5};
  const base=(id:number,entryType:string,startTime:number,duration=0,values:Record<string,number>={})=>({id,documentId:'d1',activation:0,entryType,name:entryType,startTime,duration,values});
  const entries=[
    {...base(1,'paint',50),name:'first-contentful-paint'},
    {...base(2,'resource',500,80),resourceKey:'r1',origin:'https://example.test',provenance:{resourceKey:'performance-entry'}},
    {...base(3,'long-animation-frame',200,60),scripts:[{origin:'https://example.test',duration:50,resourceKey:'r1',sourceCharPosition:12}],provenance:{scripts:'script-attribution'}},
    ...Array.from({length:60},(_,index)=>base(index+4,'event',300+index*10,24,{interactionId:index+1,processingStart:302+index*10,processingEnd:308+index*10})),
    {...base(64,'soft-navigation',1000,0,{interactionId:77}),navigationId:'illustrative-route',initialPaint:{startTime:1000,duration:100,interactionId:77,candidate:{startTime:1100,renderTime:1100,size:100}}},
    {...base(65,'interaction-contentful-paint',1000,180,{interactionId:77}),paint:{startTime:1000,duration:180,interactionId:77,candidate:{startTime:1180,renderTime:1180,size:200}}},
    {...base(66,'lifecycle',2000,0,{interactionCount:60,visible:0}),name:'hidden'},
    {...base(67,'mark',100),documentId:'d2',name:'mark'},
  ];
  const value=readBrowserTimings({schemaVersion:2,collector:'performance-observer-v2',scope:'selected-contexts',status:'ready',startedAtEpochMs:epoch,options:{workers:true,container:true,detailedAttribution:true},dropped:0,documents:[document,{...document,id:'d2',context:'worker',contextId:'w1',timeOrigin:epoch+100,late:true,supported:['mark'],enabled:['mark'],interactionCount:null,modules:[]}],entries,summaries:[],overhead:{packets:5,observerMs:2,flushMs:1,flushTimeouts:0}});
  if(!value)throw new Error('Invalid illustrative timing data.');
  return value;
}
