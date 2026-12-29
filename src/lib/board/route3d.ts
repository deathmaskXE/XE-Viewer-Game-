import {padDistance} from "./pads.ts";
import type { Board, BoardPoint } from "./types.ts";
export type SurfaceSelection={kind:"pin"|"nail"|"trace";index:number};
export function netGeometry(board:Board,net:string,selection?:SurfaceSelection|null){
  const match=(kind:SurfaceSelection["kind"],i:number,n?:string)=>net?net===n:selection?.kind===kind&&selection.index===i;
  const heights=board.copperHeightsMm??{};
  return {
    segments:board.segments.filter((s,i)=>match("trace",i,s.net)&&s.layer&&Object.hasOwn(heights,s.layer)),
    pins:board.pins.filter((p,i)=>match("pin",i,p.net)&&p.layers?.some(l=>Object.hasOwn(heights,l))),
    vias:board.nails.filter((v,i)=>match("nail",i,v.net)&&v.layers?.length===2&&v.layers.every(l=>Object.hasOwn(heights,l))),
    zones:(board.copperZones??[]).filter(z=>!!net&&z.net===net&&Object.hasOwn(heights,z.layer))
  };
}
export function boardPointToWorld(board:Board,p:BoardPoint,layer:string):[number,number,number]{
  return [p.x/board.unitsPerMm/1000,(board.copperHeightsMm?.[layer]??0)/1000,-p.y/board.unitsPerMm/1000];
}
function distanceToSegment(x:number,y:number,x1:number,y1:number,x2:number,y2:number){
  const dx=x2-x1,dy=y2-y1,t=Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-x1-t*dx,y-y1-t*dy);
}
export function pickSurfaceCopper(board:Board,layer:string,x:number,y:number,tolerance:number){
  // First require true geometric containment. Only use screen tolerance if there
  // is no actual copper hit, so a neighboring terminal cannot steal a trace click.
  type Hit=SurfaceSelection&{net:string;reference:string;pin:string;distance:number;radius:number;priority:number};
  const hits:Hit[]=[];
  board.pins.forEach((p,index)=>{if(p.layers?.includes(layer))hits.push({kind:"pin",index,net:p.net,reference:board.parts[p.part]?.name??"",pin:p.name,distance:padDistance(p,board.unitsPerMm,x,y),radius:0,priority:0});});
  board.nails.forEach((v,index)=>{if(v.layers?.includes(layer))hits.push({kind:"nail",index,net:v.net,reference:"",pin:"",distance:Math.hypot(v.x-x,v.y-y),radius:(v.diameter??0)/2,priority:1});});
  board.segments.forEach((s,index)=>{if(s.layer===layer)hits.push({kind:"trace",index,net:s.net??"",reference:"",pin:"",distance:distanceToSegment(x,y,s.x1,s.y1,s.x2,s.y2),radius:(s.width??0)/2,priority:2});});
  const exact=hits.filter(h=>h.distance<=h.radius).sort((a,b)=>a.priority-b.priority||a.distance-b.distance);
  const near=hits.filter(h=>h.distance-h.radius<=tolerance).sort((a,b)=>(a.distance-a.radius)-(b.distance-b.radius)||a.priority-b.priority);
  const hit=exact[0]??near[0];
  return hit?{kind:hit.kind,index:hit.index,net:hit.net,reference:hit.reference,pin:hit.pin}:null;
}

export function pickSurfaceNet(board:Board,layer:string,x:number,y:number,tolerance:number){
  const hit=pickSurfaceCopper(board,layer,x,y,tolerance);return hit?{net:hit.net,reference:hit.reference,pin:hit.pin}:null;
}
