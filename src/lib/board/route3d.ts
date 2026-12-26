import type { Board, BoardPoint } from "./types.ts";
export function netGeometry(board:Board,net:string){
  const heights=board.copperHeightsMm??{};
  return {
    segments:board.segments.filter(s=>s.net===net&&s.layer&&Object.hasOwn(heights,s.layer)),
    pins:board.pins.filter(p=>p.net===net&&p.layers?.some(l=>Object.hasOwn(heights,l))),
    vias:board.nails.filter(v=>v.net===net&&v.layers?.length===2&&v.layers.every(l=>Object.hasOwn(heights,l))),
    zones:(board.copperZones??[]).filter(z=>z.net===net&&Object.hasOwn(heights,z.layer))
  };
}
export function boardPointToWorld(board:Board,p:BoardPoint,layer:string):[number,number,number]{
  return [p.x/board.unitsPerMm/1000,(board.copperHeightsMm?.[layer]??0)/1000,-p.y/board.unitsPerMm/1000];
}
function distanceToSegment(x:number,y:number,x1:number,y1:number,x2:number,y2:number){
  const dx=x2-x1,dy=y2-y1,t=Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-x1-t*dx,y-y1-t*dy);
}
export function pickSurfaceNet(board:Board,layer:string,x:number,y:number,tolerance:number){
  // First require true geometric containment. Only use screen tolerance if there
  // is no actual copper hit, so a neighboring terminal cannot steal a trace click.
  type Hit={net:string;reference:string;pin:string;distance:number;radius:number;priority:number};
  const hits:Hit[]=[];
  for(const p of board.pins)if(p.net&&p.layers?.includes(layer))hits.push({net:p.net,reference:board.parts[p.part]?.name??"",pin:p.name,distance:Math.hypot(p.x-x,p.y-y),radius:Math.min(p.size?.x??0,p.size?.y??0)/2,priority:0});
  for(const v of board.nails)if(v.net&&v.layers?.includes(layer))hits.push({net:v.net,reference:"",pin:"",distance:Math.hypot(v.x-x,v.y-y),radius:(v.diameter??0)/2,priority:1});
  for(const s of board.segments)if(s.net&&s.layer===layer)hits.push({net:s.net,reference:"",pin:"",distance:distanceToSegment(x,y,s.x1,s.y1,s.x2,s.y2),radius:(s.width??0)/2,priority:2});
  const exact=hits.filter(h=>h.distance<=h.radius).sort((a,b)=>a.priority-b.priority||a.distance-b.distance);
  const near=hits.filter(h=>h.distance-h.radius<=tolerance).sort((a,b)=>(a.distance-a.radius)-(b.distance-b.radius)||a.priority-b.priority);
  const hit=exact[0]??near[0];
  return hit?{net:hit.net,reference:hit.reference,pin:hit.pin}:null;
}
