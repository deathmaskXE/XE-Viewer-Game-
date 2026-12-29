import test from "node:test";
import assert from "node:assert/strict";
import {exactTextRanges,pdfTextBoxes,matchBoxes,knownLabelAt} from "./schematic-link.ts";
test("reference and net matches are case-insensitive but exclude similar identifiers",()=>{
  assert.deepEqual(exactTextRanges("U8 U80 U8A (u8) X_U8","U8"),[[0,2],[12,14]]);
  assert.deepEqual(exactTextRanges("V_SOC V_SOC_A /V_SOC","V_SOC"),[[0,5]]);
});
test("PDF label bounds use the page transform and enable reverse probing",()=>{
  const boxes=pdfTextBoxes([{str:"U8",transform:[10,0,0,10,20,40],width:12,height:10}],{transform:[1,0,0,-1,0,100],width:100,height:100});
  assert.equal(boxes.length,1);assert.ok(Math.abs(boxes[0].x-.2)<.001);assert.ok(boxes[0].y>.50&&boxes[0].y<.61);
  const marks=matchBoxes(boxes,"U8",3);assert.equal(marks[0].page,3);
  const b=boxes[0];assert.equal(knownLabelAt(boxes,new Set(["U8"]),b.x+b.width/2,b.y+b.height/2),"U8");
  assert.equal(knownLabelAt(boxes,new Set(["U80"]),b.x,b.y),null);
});
