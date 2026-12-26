// Use the source page's proportions. Render a 4K overview and a bounded
// high-resolution crop of the visible page when the user zooms in.
export const PDF_OVERVIEW_PIXELS=3840;
export type Size={width:number;height:number};
export type Point={x:number;y:number};
export type PdfCrop={x:number;y:number;width:number;height:number;scale:number;pixelWidth:number;pixelHeight:number};
export function fitPage(page:Size,area:Size){
  return Math.max(0,Math.min((area.width-12)/page.width,(area.height-12)/page.height));
}
export function overviewScale(page:Size){return PDF_OVERVIEW_PIXELS/Math.max(page.width,page.height);}
export function visiblePdfCrop(page:Size,area:Size,displayScale:number,pan:Point,dpr:number):PdfCrop|null{
  if(displayScale<=0||area.width<16||area.height<16)return null;
  const left=(area.width-page.width*displayScale)/2+pan.x,top=(area.height-page.height*displayScale)/2+pan.y;
  const pad=64;
  const x=Math.max(0,(-left-pad)/displayScale),y=Math.max(0,(-top-pad)/displayScale);
  const endX=Math.min(page.width,(area.width-left+pad)/displayScale),endY=Math.min(page.height,(area.height-top+pad)/displayScale);
  const width=endX-x,height=endY-y;
  if(width<=0||height<=0)return null;
  const density=Math.max(dpr,2,PDF_OVERVIEW_PIXELS/Math.max(area.width,area.height));
  const wanted=displayScale*density;
  const scale=Math.min(wanted,8192/Math.max(width,height),Math.sqrt(16_000_000/(width*height)));
  if(scale<=overviewScale(page)*1.05)return null;
  return {x,y,width,height,scale,pixelWidth:Math.max(1,Math.ceil(width*scale)),pixelHeight:Math.max(1,Math.ceil(height*scale))};
}
