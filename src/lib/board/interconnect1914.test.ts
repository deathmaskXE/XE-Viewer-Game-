import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseKicad} from "./kicad.ts";
import {buildInterconnect,connectedNetworks,register1914,transformPlane,pinPoint,type Boards1914} from "./interconnect1914.ts";
const boards=Object.fromEntries([["mcu","MCU"],["soc","SOC"],["power","POWER-BUTTON"]].map(([id,file])=>[id,parseKicad(file,readFileSync(new URL("../../../public/models/xbox1914/"+file+"_Board.kicad_pcb",import.meta.url),"utf8"))])) as Boards1914;
const links=buildInterconnect(boards);
test("1914 connector pins are unique, complete and sourced from real pads",()=>{
  assert.equal(links.length,83);assert.equal(new Set(links.map(l=>l.id)).size,83);
  assert.equal(links.filter(l=>l.b.board==="soc").length,69);assert.equal(links.filter(l=>l.b.board==="power").length,14);
  assert.equal(links.filter(l=>l.status==="matched").length,62);assert.equal(links.filter(l=>l.status==="inferred").length,18);
  for(const l of links)for(const c of [l.a,l.b]){const p=pinPoint(boards,c);assert.equal(p.name,c.pin);assert.equal(p.net,c.net);assert.ok(p.layers?.includes(c.layer));}
});
test("registration aligns all physical connector pads with proper 3D rotation",()=>{
  for(const id of ["soc","power"] as const){const r=register1914(boards,links,id);assert.equal(r.flip,true);assert.ok(r.maxMm<.5);for(const l of links.filter(l=>l.b.board===id)){const a=pinPoint(boards,l.a),b=pinPoint(boards,l.b),p=transformPlane(r,[b.x/boards[id].unitsPerMm,-b.y/boards[id].unitsPerMm]);assert.ok(Math.hypot(p[0]-a.x/boards.mcu.unitsPerMm,p[1]+a.y/boards.mcu.unitsPerMm)<.5);}}
});
test("USB D+ maps from MCU through SOC and power only with inferred edges enabled",()=>{
  const g=connectedNetworks(links,{board:"mcu",net:"/2"});assert.ok(g.networks.some(n=>n.board==="soc"&&n.net==="D+"));assert.ok(g.networks.some(n=>n.board==="power"&&n.net==="/D_P"));assert.ok(!g.networks.some(n=>n.net==="D-"));
  assert.deepEqual(connectedNetworks(links,{board:"mcu",net:"/2"},false).networks,[{board:"mcu",net:"/2"}]);
});
test("explicit source conflicts are excluded from transitive continuity",()=>{
  assert.deepEqual(links.filter(l=>l.status==="review").map(l=>l.id),["P5:11","P8:11","P10:4"]);
  const g=connectedNetworks(links,{board:"mcu",net:"/63"});assert.ok(!g.networks.some(n=>n.board==="soc"&&n.net==="/SOC_Board/43"));assert.ok(!g.links.some(l=>l.status==="review"));
});
test("board-scoped net names cannot join without connector evidence",()=>{
  const g=connectedNetworks([],{board:"mcu",net:"GND"});assert.equal(g.networks.length,1);
  const x=connectedNetworks(links,{board:"mcu",net:"+3.3V"},false);assert.ok(x.networks.some(n=>n.board==="soc"&&n.net==="+3.3V"));assert.ok(!x.networks.some(n=>n.board==="power"));
});
