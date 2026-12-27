import type { Board, BoardSegment, Side } from "@/lib/board/types";

export type Bounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export type PartBox = Bounds & { cx: number; cy: number };

export type Prepared = {
  parts: PartBox[];
  bounds: Bounds;
  nets: Map<string, { pins: number[]; nails: number[] }>;
};

export type PickHit = {
  pin: number | null;
  part: number | null;
  nail: number | null;
};

export function acceptsSide(side: Side, view: Side | "both"): boolean {
  return view === "both" || side === "both" || side === view;
}

function emptyBounds(): Bounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function add(b: Bounds, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  b.minX = Math.min(b.minX, x);
  b.minY = Math.min(b.minY, y);
  b.maxX = Math.max(b.maxX, x);
  b.maxY = Math.max(b.maxY, y);
}

function finite(b: Bounds): boolean {
  return Number.isFinite(b.minX) && Number.isFinite(b.maxX);
}

export function prepare(board: Board): Prepared {
  const pinsByPart: number[][] = board.parts.map(() => []);
  const nets = new Map<string, { pins: number[]; nails: number[] }>();

  const touchNet = (name: string) => {
    const key = name.trim();
    if (!key) return null;
    let bucket = nets.get(key);
    if (!bucket) {
      bucket = { pins: [], nails: [] };
      nets.set(key, bucket);
    }
    return bucket;
  };

  board.pins.forEach((pin, index) => {
    if (pin.part >= 0 && pin.part < pinsByPart.length) pinsByPart[pin.part].push(index);
    touchNet(pin.net)?.pins.push(index);
  });
  board.nails.forEach((nail, index) => {
    touchNet(nail.net)?.nails.push(index);
  });

  // Some boardviews supply routes without pins; keep those real nets searchable.
  for(const segment of board.segments)if(segment.net)touchNet(segment.net);
  for(const zone of board.copperZones??[])if(zone.net)touchNet(zone.net);

  const parts: PartBox[] = board.parts.map((part, index) => {
    const box = emptyBounds();
    for (const pinIndex of pinsByPart[index]) {
      const pin = board.pins[pinIndex];
      add(box, pin.x, pin.y);
    }
    if (!finite(box) && part.center) {
      const w = part.w ?? 40;
      const h = part.h ?? 24;
      add(box, part.center.x - w / 2, part.center.y - h / 2);
      add(box, part.center.x + w / 2, part.center.y + h / 2);
    }
    if (!finite(box)) {
      add(box, 0, 0);
      add(box, 20, 20);
    }
    const spanX = box.maxX - box.minX;
    const spanY = box.maxY - box.minY;
    const pad =
      pinsByPart[index].length <= 1
        ? Math.max(12, Math.min(spanX, spanY) * 0.2 + 8)
        : Math.max(6, Math.min(spanX, spanY) * 0.12 + 4);
    box.minX -= pad;
    box.minY -= pad;
    box.maxX += pad;
    box.maxY += pad;
    return {
      ...box,
      cx: (box.minX + box.maxX) / 2,
      cy: (box.minY + box.maxY) / 2,
    };
  });

  const bounds = emptyBounds();
  for (const point of board.outline) add(bounds, point.x, point.y);
  for (const segment of board.segments) {
    add(bounds, segment.x1, segment.y1);
    add(bounds, segment.x2, segment.y2);
  }
  for (const box of parts) {
    add(bounds, box.minX, box.minY);
    add(bounds, box.maxX, box.maxY);
  }
  for (const pin of board.pins) add(bounds, pin.x, pin.y);
  for (const nail of board.nails) add(bounds, nail.x, nail.y);
  if (!finite(bounds)) {
    bounds.minX = 0;
    bounds.minY = 0;
    bounds.maxX = 100;
    bounds.maxY = 100;
  }
  const margin = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.03;
  bounds.minX -= margin;
  bounds.minY -= margin;
  bounds.maxX += margin;
  bounds.maxY += margin;

  return { parts, bounds, nets };
}

export function pickAt(
  board: Board,
  prep: Prepared,
  x: number,
  y: number,
  view: Side,
  radius: number,
): PickHit {
  let pin: number | null = null;
  let bestPin = radius * radius;
  board.pins.forEach((item, index) => {
    if (!acceptsSide(item.side, view)) return;
    const dx = item.x - x;
    const dy = item.y - y;
    const d = dx * dx + dy * dy;
    if (d <= bestPin) {
      bestPin = d;
      pin = index;
    }
  });
  if (pin != null) {
    const owner = board.pins[pin].part;
    return { pin, part: owner >= 0 ? owner : null, nail: null };
  }

  let nail: number | null = null;
  let bestNail = radius * radius;
  board.nails.forEach((item, index) => {
    if (!acceptsSide(item.side, view)) return;
    const dx = item.x - x;
    const dy = item.y - y;
    const d = dx * dx + dy * dy;
    if (d <= bestNail) {
      bestNail = d;
      nail = index;
    }
  });
  if (nail != null) return { pin: null, part: null, nail };

  let part: number | null = null;
  let bestArea = Infinity;
  prep.parts.forEach((box, index) => {
    const item = board.parts[index];
    if (!item || !acceptsSide(item.side, view)) return;
    if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) return;
    const area = (box.maxX - box.minX) * (box.maxY - box.minY);
    if (area < bestArea) {
      bestArea = area;
      part = index;
    }
  });
  return { pin: null, part, nail: null };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Nearest eligible real geometry segment. Hidden layers and non-copper graphics can be excluded. */
export function pickTraceSegment(board: Board, x:number, y:number, radius:number, eligible:(segment:BoardSegment)=>boolean=()=>true):BoardSegment|null {
  let best=radius,hit:BoardSegment|null=null;
  for(const segment of board.segments){
    if(!eligible(segment))continue;
    const distance=distToSegment(x,y,segment.x1,segment.y1,segment.x2,segment.y2);
    // Actual trace width participates in hit testing, but does not change source coordinates.
    const edgeDistance=Math.max(0,distance-(segment.width??0)/2);
    if(edgeDistance<=best){best=edgeDistance;hit=segment;}
  }
  return hit;
}
export function pickTrace(board: Board,x:number,y:number,radius:number,eligible:(segment:BoardSegment)=>boolean=()=>true):string|null {
  return pickTraceSegment(board,x,y,radius,s=>Boolean(s.net)&&eligible(s))?.net??null;
}

export type CopperHit={kind:"pin"|"nail"|"trace";index:number;net:string};
type CopperPickOptions={
  pin?: (p:Board["pins"][number],i:number)=>boolean;
  nail?: (p:Board["nails"][number],i:number)=>boolean;
  trace?: (p:BoardSegment,i:number)=>boolean;
  tracePriority?: (p:BoardSegment)=>number;
};
/** Rank actual visible copper containment before using nearby screen tolerance.
 * Unknown-sized pads use the same visual hit radius as their 2D markers. */
export function pickBoardCopper(board:Board,x:number,y:number,zoom:number,options:CopperPickOptions={}):CopperHit|null{
  const z=Math.max(zoom,1e-9),tolerance=6/z;
  type Candidate=CopperHit&{edge:number;distance:number;priority:number};
  const candidates:Candidate[]=[];
  const add=(kind:CopperHit["kind"],index:number,net:string,edge:number,distance:number,priority:number)=>{
    if(edge<=tolerance)candidates.push({kind,index,net,edge,distance,priority});
  };
  const marker=Math.max(1.4,Math.min(14,8*z))/2/z;
  board.pins.forEach((p,i)=>{
    if(options.pin&&!options.pin(p,i))return;
    const dx=Math.abs(x-p.x),dy=Math.abs(y-p.y),rx=marker,ry=marker;
    // Known-size copper may be larger than the generic marker. Preserve
    // visible marker selection, and prioritize actual copper containment.
    const sx=Math.max(rx,(p.size?.x??0)/2),sy=Math.max(ry,(p.size?.y??0)/2);
    const edge=Math.hypot(Math.max(0,dx-sx),Math.max(0,dy-sy));
    add("pin",i,p.net,edge,Math.hypot(dx,dy),0);
  });
  board.nails.forEach((p,i)=>{
    if(options.nail&&!options.nail(p,i))return;
    const distance=Math.hypot(x-p.x,y-p.y);
    add("nail",i,p.net,Math.max(0,distance-Math.max(4/z,(p.diameter??0)/2)),distance,1);
  });
  board.segments.forEach((p,i)=>{
    if(options.trace&&!options.trace(p,i))return;
    const distance=distToSegment(x,y,p.x1,p.y1,p.x2,p.y2);
    const width=Math.max(p.width??0,.55/z);
    add("trace",i,p.net??"",Math.max(0,distance-width/2),distance,2+(options.tracePriority?.(p)??0));
  });
  const exact=candidates.filter(c=>c.edge===0).sort((a,b)=>a.priority-b.priority||a.distance-b.distance);
  const hit=exact[0]??candidates.sort((a,b)=>a.edge-b.edge||a.priority-b.priority||a.distance-b.distance)[0];
  return hit?{kind:hit.kind,index:hit.index,net:hit.net}:null;
}
