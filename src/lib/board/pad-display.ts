import type {Board,BoardPoint} from "./types.ts";
import {ellipse,padBounds,padLoops,rectangle,loopDistance} from "./pads.ts";

type Layout={loops:BoardPoint[][];adjusted:boolean;exact:boolean};
/** Clip an approximate footprint at a plane perpendicular to the line
 * between two pad centres. This changes only the rendered polygon, never
 * the pad centre, source board, pad index, electrical net or trace geometry. */
function clip(loop:BoardPoint[],nx:number,ny:number,limit:number):BoardPoint[]{
  const out:BoardPoint[]=[];
  for(let i=0;i<loop.length;i++){
    const a=loop[i],b=loop[(i+1)%loop.length],da=a.x*nx+a.y*ny-limit,db=b.x*nx+b.y*ny-limit;
    if(da<=0)out.push(a);
    if((da<=0)!==(db<=0)){const t=da/(da-db);out.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});}
  }
  return out;
}
const support=(loops:BoardPoint[][],nx:number,ny:number)=>Math.max(...loops.flatMap(loop=>loop.map(p=>p.x*nx+p.y*ny)));
/** Recover visible separation for legacy boardviews that have only pad
 * dimensions (possibly unrotated), or centres without sizes. Trust explicit
 * copper polygons, and don't clamp pads belonging to opposite layers.
 * A sweep through actual bounds avoids the all-pairs cost on dense PCBs. */
export function separatedPadLayouts(board:Board,units:number,layers:string[][]):Map<number,Layout>{
  const layouts=new Map<number,Layout>();
  const items=board.pins.flatMap((p,index)=>{
    if(!layers[index]?.length||!Number.isFinite(p.x)||!Number.isFinite(p.y))return [];
    const exact=!!p.copperOutlines?.length,known=!!p.size&&p.size.x>0&&p.size.y>0;
    const loops=exact?padLoops(p,units):known?[rectangle(p.size!.x,p.size!.y)]:[ellipse(.24*units,.24*units,24)];
    const bounds=padBounds(loops);
    if(!Number.isFinite(bounds.width)||bounds.width<=0||bounds.height<=0)return [];
    const layout={loops,adjusted:false,exact};layouts.set(index,layout);
    return [{p,index,layout,x0:p.x+bounds.minX,x1:p.x+bounds.maxX,y0:p.y+bounds.minY,y1:p.y+bounds.maxY}];
  }).sort((a,b)=>a.x0-b.x0);
  const margin=.055*units,epsilon=units*1e-8;
  const trim=(layout:Layout,nx:number,ny:number,limit:number)=>{
    if(layout.exact||limit<=epsilon||support(layout.loops,nx,ny)<=limit+epsilon)return;
    const loops=layout.loops.map(loop=>clip(loop,nx,ny,limit)).filter(loop=>loop.length>=3);
    if(!loops.length)return;
    layout.loops=loops;layout.adjusted=true;
  };
  for(let i=0;i<items.length;i++){
    const a=items[i];
    for(let j=i+1;j<items.length&&items[j].x0<a.x1+margin;j++){
      const b=items[j];
      if(a.layout.exact&&b.layout.exact||b.y0>=a.y1+margin||b.y1<=a.y0-margin)continue;
      if(!layers[a.index].some(id=>layers[b.index].includes(id)))continue;
      const dx=b.p.x-a.p.x,dy=b.p.y-a.p.y,d=Math.hypot(dx,dy);
      // Coincident source centres cannot be meaningfully separated.
      if(d<=epsilon)continue;
      const nx=dx/d,ny=dy/d,gap=Math.min(margin,d*.15);
      const sa=support(a.layout.loops,nx,ny),sb=support(b.layout.loops,-nx,-ny);
      if(sa+sb<=d-gap+epsilon)continue;
      if(a.layout.exact){trim(b.layout,-nx,-ny,d-gap-sa);continue;}
      if(b.layout.exact){trim(a.layout,nx,ny,d-gap-sb);continue;}
      // Split the available space without shrinking a small pad unnecessarily.
      const half=(d-gap)/2;
      const limitA=Math.min(sa,Math.max(half,d-gap-sb));
      const limitB=d-gap-limitA;
      trim(a.layout,nx,ny,limitA);
      trim(b.layout,-nx,-ny,limitB);
    }
  }
  return layouts;
}

const surfaceCache=new WeakMap<Board,Map<Board["pins"][number],BoardPoint[][]>>();
/** The same visible footprint for the base copper, static selection and
 * animated fill. Legacy pads stay separated on each drawing face. */
export function surfacePadLayouts(board:Board):Map<Board["pins"][number],BoardPoint[][]>{
  const cached=surfaceCache.get(board);if(cached)return cached;
  const layers=board.pins.map(p=>p.layers?.length===0?[]:p.side==="both"?["top","bottom"]:[p.side]);
  const layout=separatedPadLayouts(board,board.unitsPerMm||1,layers);
  const result=new Map([...layout].map(([i,l])=>[board.pins[i],l.loops]));
  surfaceCache.set(board,result);return result;
}

/** UI hit testing follows the rendered (not enlarged legacy) footprint.
 * Source copper and routing analysis continue to use padDistance. */
export function surfacePadDistance(board:Board,p:Board["pins"][number],x:number,y:number){
  const loops=surfacePadLayouts(board).get(p)??padLoops(p,board.unitsPerMm);
  return Math.min(...loops.map(loop=>loopDistance(loop,x-p.x,y-p.y)));
}
