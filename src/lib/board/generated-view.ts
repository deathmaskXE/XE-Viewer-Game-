import {generatedFaceLayerIds,type GeneratedFace,type GeneratedPlan} from "./generated-pcb.ts";
import type {Side} from "./types.ts";

/** The X-ray switch controls penetration; layer filters control which
 * recorded geometry is eligible. Include confirmed internal layers on
 * both exterior presets, so X-ray works from either side independently. */
export function generatedViewLayerIds(plan:GeneratedPlan,mode:GeneratedFace,includeInner=true):Set<string>{
  const ids=generatedFaceLayerIds(plan,mode);
  if(includeInner&&(mode==="top"||mode==="bottom"||mode==="exterior")){
    for(const id of generatedFaceLayerIds(plan,"inner"))ids.add(id);
  }
  return ids;
}

/** Each newly generated PCB opens with the two exterior faces only. */
export function generatedOpeningLayerIds(plan:GeneratedPlan):Set<string>{
  return new Set(plan.layers.filter(l=>l.role==="top"||l.role==="bottom").map(l=>l.id));
}

/** A deliberate X-ray toggle enables the recorded internal layers; on
 * returning to solid mode the displayed filters reset to the outer faces. */
export function generatedXrayLayerIds(plan:GeneratedPlan,filters:Set<string>,enabled:boolean):Set<string>{
  if(!enabled)return generatedOpeningLayerIds(plan);
  return new Set([...filters,...plan.layers.filter(l=>l.role==="inner"||l.role==="unknown").map(l=>l.id)]);
}

/** Two-camera mode displays the same board and net on each physical side.
 * Internal and unassigned layers stay selectable in both panels. */
export function generatedPaneLayerIds(plan:GeneratedPlan,filters:Set<string>,face:Exclude<Side,"both">):Set<string>{
  const opposite=generatedFaceLayerIds(plan,face==="top"?"bottom":"top");
  return new Set([...filters].filter(id=>!opposite.has(id)));
}

export type ViewRect={x:number;y:number;width:number;height:number};
export function generatedViewRects(width:number,height:number,both:boolean):ViewRect[]{
  const w=Math.max(1,Math.round(width)),h=Math.max(1,Math.round(height));
  if(!both)return [{x:0,y:0,width:w,height:h}];
  // Keep both boards useful in tall/mobile windows.
  if(w<h){
    const top=Math.max(1,Math.floor(h/2));
    return [{x:0,y:h-top,width:w,height:top},{x:0,y:0,width:w,height:Math.max(1,h-top)}];
  }
  const left=Math.max(1,Math.floor(w/2));
  return [{x:0,y:0,width:left,height:h},{x:left,y:0,width:Math.max(1,w-left),height:h}];
}

/** In opaque mode the opposite surface is never eligible, even for
 * Red completa or a manually enabled layer. Reference drawings with a
 * known display face are treated like that face, not a physical stack. */
export function opaqueFaceLayerIds(plan:GeneratedPlan,filters:Set<string>,face:Side):Set<string>{
  const allowed=generatedFaceLayerIds(plan,face==="both"?"exterior":face);
  return new Set([...filters].filter(id=>allowed.has(id)));
}
