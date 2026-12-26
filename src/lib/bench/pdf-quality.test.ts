import assert from "node:assert/strict";
import test from "node:test";
import {fitPage,overviewScale,visiblePdfCrop} from "./pdf-quality.ts";
test("PDF overview is 4K and proportional for landscape and portrait",()=>{
  for(const p of [{width:1200,height:850},{width:850,height:1200}]){
    assert.equal(Math.max(p.width,p.height)*overviewScale(p),3840);
    const f=fitPage(p,{width:1600,height:800});
    assert.ok(p.width*f<=1588&&p.height*f<=788);
  }
});
test("deep zoom renders the visible PDF crop, not an enlarged overview",()=>{
  const page={width:1200,height:850},area={width:1600,height:800};
  const scale=fitPage(page,area)*12;
  const crop=visiblePdfCrop(page,area,scale,{x:0,y:0},1)!;
  assert.ok(crop.scale>overviewScale(page));
  assert.ok(crop.width<page.width&&crop.height<page.height);
  assert.ok(crop.pixelWidth*crop.pixelHeight<16_050_000);
  assert.equal(visiblePdfCrop(page,area,scale,{x:99999,y:0},1),null);
  const shifted=visiblePdfCrop(page,area,scale,{x:400,y:-400},2)!;
  assert.ok(shifted.x<crop.x&&shifted.y>crop.y);
});
