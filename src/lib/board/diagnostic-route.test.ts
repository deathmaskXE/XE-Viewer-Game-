import test from "node:test";
import assert from "node:assert/strict";
import type {Board} from "./types.ts";
import {findPointRoute,buildFlowSpans,pulseRanges,networkSummary} from "./diagnostic-route.ts";
const fixture=():Board=>({name:"Route fixture",format:"JSON",unitsPerMm:1,outline:[],parts:[{name:"U8",side:"top",kind:"smd"},{name:"R1",side:"bottom",kind:"smd"}],pins:[{x:0,y:0,part:0,net:"SIG",name:"1",side:"top",layers:["F.Cu"]},{x:9,y:0,part:1,net:"SIG",name:"1",side:"bottom",layers:["B.Cu"]},{x:0,y:1,part:0,net:"OTHER",name:"2",side:"top",layers:["F.Cu"]}],nails:[{x:4,y:0,side:"both",net:"SIG",probe:0,layers:["F.Cu","B.Cu"]}],copperStack:["F.Cu","In1.Cu","B.Cu"],segments:[{x1:0,y1:0,x2:4,y2:0,layer:"F.Cu",net:"SIG",width:.2},{x1:4,y1:0,x2:9,y2:0,layer:"B.Cu",net:"SIG",width:.2},{x1:4,y1:0,x2:4,y2:3,layer:"F.Cu",net:"SIG",width:.2},{x1:0,y1:1,x2:4,y2:1,layer:"F.Cu",net:"OTHER",width:.2}]});
const origin={kind:"pin",index:0} as const,dest={kind:"pin",index:1} as const;
test("documented via routes across real layers without including the branch",()=>{
  const b=fixture(),r=findPointRoute(b,origin,dest);
  assert.equal(r.status,"ok");assert.deepEqual(r.segments.sort(),[0,1]);assert.deepEqual(r.vias,[0]);assert.equal(r.lengthMm,9);
  assert.equal(networkSummary(b,"SIG").components.length,2);assert.equal(networkSummary(b,"SIG").traces,3);
});
test("same XY on separate layers is not continuity without a recorded via",()=>{
  const b=fixture();b.nails=[];assert.equal(findPointRoute(b,origin,dest).status,"disconnected");
  assert.equal(findPointRoute(b,origin,{kind:"pin",index:2}).status,"different");
});
test("animated spans stay inside recorded traces and follow graph distance",()=>{
  const b=fixture();const spans=buildFlowSpans(b,"SIG",origin);
  assert.deepEqual(spans.map(s=>s.index),[0,1,2]);assert.ok(spans.find(s=>s.index===1)!.from>=4);
  for(let t=0;t<4;t+=.05)for(const s of spans)for(const [a,c] of pulseRanges(s,t)){assert.ok(a>=0&&c<=1&&a<c);}
  assert.notDeepEqual(pulseRanges(spans[0],0.1),pulseRanges(spans[0],0.2));
});
