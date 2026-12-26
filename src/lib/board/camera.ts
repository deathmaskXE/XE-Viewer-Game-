import type { BoardPoint } from "./types.ts";
export type CameraPose={x:number;y:number;zoom:number};
export type ViewSize={w:number;h:number};
export type CameraPane="front"|"rear";
export type LinkedCamera={
  projectId:string|null;
  source:CameraPane;
  center:BoardPoint;
  zoom:number;
  fitZoom:number;
  /** Rotation in the non-mirrored PCB coordinate system. */
  rotation:number;
  cursor:{world:BoardPoint;u:number;v:number}|null;
};
const norm=(a:number)=>((a%360)+360)%360;
const mirrorX=(x:number,mirror:boolean,originX:number)=>mirror?2*originX-x:x;
export function rotateScreenPoint(p:BoardPoint,size:ViewSize,degrees:number):BoardPoint {
  const a=degrees*Math.PI/180,x=p.x-size.w/2,y=p.y-size.h/2;
  return {x:x*Math.cos(a)-y*Math.sin(a)+size.w/2,y:x*Math.sin(a)+y*Math.cos(a)+size.h/2};
}
export function projectCameraPoint(world:BoardPoint,cam:CameraPose,size:ViewSize,mirror:boolean,originX:number,rotation:number):BoardPoint {
  return rotateScreenPoint({x:(mirrorX(world.x,mirror,originX)-cam.x)*cam.zoom+size.w/2,y:(cam.y-world.y)*cam.zoom+size.h/2},size,rotation);
}
export function anchorCameraPoint(world:BoardPoint,screen:BoardPoint,zoom:number,size:ViewSize,mirror:boolean,originX:number,rotation:number):CameraPose {
  const p=rotateScreenPoint(screen,size,-rotation);
  return {x:mirrorX(world.x,mirror,originX)-(p.x-size.w/2)/zoom,y:world.y+(p.y-size.h/2)/zoom,zoom};
}
export function captureCamera(projectId:string|null,source:CameraPane,cam:CameraPose,size:ViewSize,mirror:boolean,originX:number,rotation:number,marker:BoardPoint|null,fitZoom=cam.zoom):LinkedCamera {
  let cursor:LinkedCamera["cursor"]=null;
  if(marker&&size.w>0&&size.h>0){
    const p=projectCameraPoint(marker,cam,size,mirror,originX,rotation);
    cursor={world:{...marker},u:mirror?1-p.x/size.w:p.x/size.w,v:p.y/size.h};
  }
  return {projectId,source,center:{x:mirrorX(cam.x,mirror,originX),y:cam.y},zoom:cam.zoom,fitZoom,rotation:norm(mirror?-rotation:rotation),cursor};
}
export function followCamera(snapshot:LinkedCamera,size:ViewSize,mirror:boolean,originX:number):{cam:CameraPose;rotation:number}{
  const rotation=norm(mirror?-snapshot.rotation:snapshot.rotation);
  const cam={x:mirrorX(snapshot.center.x,mirror,originX),y:snapshot.center.y,zoom:snapshot.zoom};
  if(!snapshot.cursor||size.w<=0||size.h<=0)return {cam,rotation};
  // Keep the actual board location within the other viewport, accounting for
  // unequal dimensions, mirror and rotation.  Never clamp the marker's PCB coordinates.
  const clamp=(n:number,span:number)=>{const margin=Math.min(20,span/2);return Math.max(margin,Math.min(span-margin,n));};
  const target={x:clamp((mirror?1-snapshot.cursor.u:snapshot.cursor.u)*size.w,size.w),y:clamp(snapshot.cursor.v*size.h,size.h)};
  return {cam:anchorCameraPoint(snapshot.cursor.world,target,snapshot.zoom,size,mirror,originX,rotation),rotation};
}
