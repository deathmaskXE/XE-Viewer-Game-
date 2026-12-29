import type {BoardPin,BoardPoint} from "./types.ts";

const positive=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
export const isCopperPad=(pin:BoardPin)=>pin.layers===undefined||pin.layers.length>0;

/** All loops are relative to the pad centre, in board X/Y coordinates.
 * The same footprint is consumed by paint, hit testing, routing and 3D. */
export function rectangle(w:number,h:number):BoardPoint[]{
  return [{x:-w/2,y:-h/2},{x:w/2,y:-h/2},{x:w/2,y:h/2},{x:-w/2,y:h/2}];
}
export function ellipse(w:number,h:number,steps=48):BoardPoint[]{
  return Array.from({length:steps},(_,i)=>({x:Math.cos(i*Math.PI*2/steps)*w/2,y:Math.sin(i*Math.PI*2/steps)*h/2}));
}
export function roundedRectangle(w:number,h:number,r:number):BoardPoint[]{
  r=Math.max(0,Math.min(r,w/2,h/2));if(r<1e-10)return rectangle(w,h);
  const result:BoardPoint[]=[];
  for(let i=0;i<4;i++){
    const theta=i*Math.PI/2,cx=(i===0||i===3?1:-1)*(w/2-r),cy=(i<2?1:-1)*(h/2-r);
    for(let j=0;j<=12;j++){const a=theta+j*Math.PI/24;result.push({x:cx+r*Math.cos(a),y:cy+r*Math.sin(a)});}
  }
  return result;
}
export function normalizeLoop(loop:BoardPoint[]):BoardPoint[]{
  const area=loop.reduce((sum,p,i)=>{const q=loop[(i+1)%loop.length];return sum+p.x*q.y-q.x*p.y;},0);
  return area<0?[...loop].reverse():loop;
}
function distanceToLine(x:number,y:number,a:BoardPoint,b:BoardPoint){
  const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-a.x-t*dx,y-a.y-t*dy);
}
export function loopDistance(loop:BoardPoint[],x:number,y:number):number{
  let inside=false,edge=Infinity;
  for(let i=0,j=loop.length-1;i<loop.length;j=i++){
    const a=loop[i],b=loop[j];
    if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    edge=Math.min(edge,distanceToLine(x,y,a,b));
  }
  return inside?0:edge;
}
export function padLoops(pin:BoardPin,unitsPerMm:number):BoardPoint[][]{
  if(pin.copperOutlines?.length)return pin.copperOutlines;
  const w=positive(pin.size?.x)?pin.size.x:.24*unitsPerMm,h=positive(pin.size?.y)?pin.size.y:.24*unitsPerMm;
  return [rectangle(w,h)];
}
export function padDistance(pin:BoardPin,unitsPerMm:number,x:number,y:number):number{
  if(!isCopperPad(pin))return Infinity;
  return Math.min(...padLoops(pin,unitsPerMm).map(loop=>loopDistance(loop,x-pin.x,y-pin.y)));
}
export function padBounds(loops:BoardPoint[][]){
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const loop of loops)for(const p of loop){minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);}
  return {minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY};
}
