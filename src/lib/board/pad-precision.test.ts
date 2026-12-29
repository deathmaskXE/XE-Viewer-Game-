import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {parseBoard} from "./parse.ts";
import {padBounds,padDistance,padLoops} from "./pads.ts";
import {acceptsSide,pickBoardCopper} from "./geometry.ts";
import {pickSurfaceCopper,netGeometry} from "./route3d.ts";
import {generatePcbPlan} from "./generated-pcb.ts";
import {buildFlowSpans} from "./diagnostic-route.ts";
import {createGeneratedModel,applyModelVisibility,createGeneratedHighlight,pickGenerated,disposeGenerated} from "../../components/bench/generated-pcb-mesh.ts";
import * as THREE from "three";

const source=await readFile(new URL("../../../public/models/xbox1914/MCU_Board.kicad_pcb",import.meta.url));
const board=await parseBoard("MCU_Board.kicad_pcb",source),u=board.unitsPerMm;
const pin=(ref:string,name:string)=>{const index=board.pins.findIndex(p=>board.parts[p.part]?.name===ref&&p.name===name);assert.ok(index>=0);return {p:board.pins[index],index};};
test("real 1914 P9 rear pin 2 respects absolute pad rotation and leaves neighbors intact",()=>{
 const {p,index}=pin("P9","2"),prev=pin("P9","1").p,next=pin("P9","3").p;
 const ext=padBounds(padLoops(p,u));
 assert.ok(Math.abs(ext.width/u-.85)<1e-7);assert.ok(Math.abs(ext.height/u-1.9612)<1e-7);
 assert.ok(p.x+ext.minX>Math.min(prev.x,next.x)+padBounds(padLoops(prev,u)).maxX);
 assert.ok(p.x+ext.maxX<Math.max(prev.x,next.x)+padBounds(padLoops(next,u)).minX);
 // An exact click near the end of the tall pad must beat nearby copper.
 const hit=pickBoardCopper(board,p.x,p.y+.9*u,12,{pin:p=>acceptsSide(p.side,"bottom"),trace:s=>s.layer==="B.Cu"});
 assert.deepEqual(hit,{kind:"pin",index,net:"/46"});
 assert.equal(padDistance(p,u,prev.x,prev.y)>0,true);
 assert.equal(padDistance(p,u,next.x,next.y)>0,true);
 assert.equal(pickSurfaceCopper(board,"B.Cu",p.x,p.y+.9*u,.01*u)?.index,index);
});
test("real 1914 U8 excludes its eight mask/paste-only pseudo-pads and selects full copper nets",()=>{
 const pins=board.pins.filter(p=>board.parts[p.part]?.name==="U8");
 assert.deepEqual(pins.map(p=>p.name),["1","2","3","4","5"]);
 for(const [name,net] of [["1","+1V8"],["2","GND"],["3","/46"],["4","+3.3V"]]){
  const {p,index}=pin("U8",name);
  assert.equal(p.net,net);assert.ok(p.copperOutlines?.length);
  assert.deepEqual(pickBoardCopper(board,p.x,p.y,100,{pin:p=>acceptsSide(p.side,"top"),trace:s=>s.layer==="F.Cu"}),{kind:"pin",index,net});
  assert.equal(pickSurfaceCopper(board,"F.Cu",p.x,p.y,.01*u)?.net,net);
  assert.ok(netGeometry(board,net,{kind:"pin",index}).segments.length>0);
  assert.ok(buildFlowSpans(board,net,{kind:"pin",index}).length>0);
 }
});
test("a stored auxiliary mask pad cannot intercept a real terminal, even in older cached boards",()=>{
 const {p}=pin("U8","4"),legacy={...board,pins:[{...p,name:"",layers:[],net:""},p]};
 const hit=pickBoardCopper(legacy,p.x,p.y,10,{trace:()=>false,nail:()=>false});
 assert.deepEqual(hit,{kind:"pin",index:1,net:"+3.3V"});
});
test("3D generator preserves the exact P9 footprint and the U8 custom copper polygon",()=>{
 const plan=generatePcbPlan(board),{p,index}=pin("P9","2"),u8=pin("U8","4");
 const prim=plan.primitives.find(a=>a.kind==="pin"&&a.index===index&&a.layerIds.includes("B.Cu"))!;
 assert.equal(prim.shape,"polygon");assert.ok(Math.abs(prim.size[0]-.85)<1e-7);assert.ok(Math.abs(prim.size[2]-1.9612)<1e-7);
 const custom=plan.primitives.find(a=>a.kind==="pin"&&a.index===u8.index)!;
 assert.equal(custom.shape,"polygon");assert.equal(custom.contours?.[0].length,5);
 const model=createGeneratedModel(plan);model.root.updateMatrixWorld(true);
 const visible=applyModelVisibility(model,plan,new Set(["B.Cu"]),false,false,"bottom");
 const highlight=createGeneratedHighlight(plan,p.net,{kind:"pin",index},visible,false,false,true,"bottom",visible);
 const ray=new THREE.Raycaster(new THREE.Vector3(prim.center[0],-10,prim.center[2]-.9),new THREE.Vector3(0,1,0));
 assert.deepEqual(pickGenerated(model,ray,highlight),{selection:{kind:"pin",index},net:p.net});
 disposeGenerated(highlight);disposeGenerated(model.root);
});
test("JSON roundtrip preserves source pad contours and the reader version",async()=>{
 const copy=await parseBoard("mcu.json",new TextEncoder().encode(JSON.stringify(board)));
 assert.equal(copy.padGeometryVersion,1);assert.deepEqual(copy.pins[pin("U8","4").index].copperOutlines,pin("U8","4").p.copperOutlines);
});
