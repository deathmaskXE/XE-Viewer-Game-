import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { acceptsSide, pickAt, pickTraceSegment, pickBoardCopper, prepare, type Bounds } from "@/lib/board/geometry";
import {isCopperPad,padLoops,padBounds} from "@/lib/board/pads";
import {surfacePadLayouts} from "@/lib/board/pad-display";
import type { Board, BoardPin, BoardSegment, Side } from "@/lib/board/types";
import { formatMm, formatSpan } from "@/lib/board/units";
import type { OverlayRecord, Tool, ViewSide } from "@/lib/bench/model";
import { useBench } from "@/lib/bench/store";
import { captureCamera, followCamera, projectCameraPoint, anchorCameraPoint, rotateScreenPoint, type LinkedCamera, type CameraPane } from "@/lib/board/camera";

export type ViewportHandle = {
  fit: () => void;
  rotateBy: (degrees: number) => void;
  zoomBy: (factor: number) => void;
  panBy: (dx: number, dy: number) => void;
};

import { DEFAULT_BOARD_LAYERS, segmentLayerVisible, segmentRole, drawingFace, selectionLayerVisible, selectedRouteVisible, copperColor, MASK_BODY_COLOR, TRACE_SELECTED_FILL, TRACE_SELECTION_OUTLINE, TRACE_OUTLINE_PX, traceLayerLabel, type BoardLayerState, type CopperAppearance, type LayerAssignments, type LayerRole } from "@/lib/board/layers";
import {pulseRanges,padPulseOpacity,type CopperPoint,type FlowSpan} from "@/lib/board/diagnostic-route";
import {componentEnvelope} from "@/lib/board/component-style";
import {recoverOutlineLoops} from "@/lib/board/generated-pcb";
const isGround = (net?: string) => /(?:^|[^a-z0-9])(?:[adp]?gnd|ground|vss)(?:$|[^a-z0-9])/i.test(net ?? "");
type Props = {
  board: Board | null;
  layers?: BoardLayerState;
  layerAssignments?: LayerAssignments;
  appearance?:CopperAppearance;
  illuminate?:boolean;flowEnabled?:boolean;flowSpans?:FlowSpan[];routeFilter?:{segments:Set<number>;vias:Set<number>;points:CopperPoint[]};onCopperPoint?:(p:CopperPoint)=>void;
  projectId: string | null;
  overlays: OverlayRecord[];
  urls: Record<string, string>;
  unitsPerMm: number;
  ref?: Ref<ViewportHandle>;
  linked?: boolean;
  pane?: CameraPane;
  linkedCamera?: LinkedCamera | null;
  onCameraSync?: (snapshot:LinkedCamera)=>void;
  strictFace?: boolean;
  viewSide?: ViewSide;
  viewMirror?: boolean;
};

const PAL = {
  bg: "#ffffff",
  fill: MASK_BODY_COLOR,
  outline: "#729180",
  partTop: "#839473",
  partBot: "#657756",
  pin: "#273747",
  pinBot: "#273747",
  nail: "#008a9e",
  hot: "#ffffff",
  net: "#008b9f",
  text: "#141b11",
  dim: "rgba(176,216,229,0.28)",
};

type Cam = { x: number; y: number; zoom: number };

export function Viewport({ board, layers = DEFAULT_BOARD_LAYERS, layerAssignments = {}, appearance="mask",illuminate=true,flowEnabled=false,flowSpans=[],routeFilter,onCopperPoint, projectId, overlays, urls, unitsPerMm, ref, viewSide, viewMirror, strictFace = false, linked=false, pane="front", linkedCamera=null, onCameraSync }: Props) {
  const layerRef = useRef(layers);
  layerRef.current = layers;
  const assignmentRef = useRef(layerAssignments);
  assignmentRef.current = layerAssignments;
  const appearanceRef=useRef(appearance);appearanceRef.current=appearance;
  const diagnosticRef=useRef({illuminate,flowEnabled,flowSpans,routeFilter,onCopperPoint});diagnosticRef.current={illuminate,flowEnabled,flowSpans,routeFilter,onCopperPoint};
  const flowCanvas=useRef<HTMLCanvasElement>(null);
  const linkedRef=useRef({linked,pane,snapshot:linkedCamera,onCameraSync,projectId});
  linkedRef.current={linked,pane,snapshot:linkedCamera,onCameraSync,projectId};
  const routeVisible=(b:Board,s:Pick<BoardSegment,"layer"|"side"|"net">,v:Side)=>diagnosticRef.current.illuminate&&selectedRouteVisible(b,s,latest.current.selectedNet,v,linkedRef.current.linked,assignmentRef.current,layerRef.current);
  const eligibleTrace=(b:Board,s:BoardSegment,v:Side)=>segmentRole(b,s,assignmentRef.current)!=="graphic"&&(segmentLayerVisible(b,s,layerRef.current,v,assignmentRef.current)||routeVisible(b,s,v));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const cam = useRef<Cam>({ x: 0, y: 0, zoom: 1 });
  const fitZoom = useRef(1);
  const rotation = useRef(0);
  const userMoved = useRef(false);
  const size = useRef({ w: 1, h: 1 });
  const [hud, setHud] = useState("100% · Pad preciso");
  const [cursor, setCursor] = useState("");
  const [hover, setHover] = useState<{ sx: number; sy: number; label: string } | null>(null);
  const images = useRef(new Map<string, HTMLImageElement>());
  const frame = useRef(0);
  const space = useRef(false);
  const pointers = useRef(new Map<number, { sx: number; sy: number }>());

  const storedSide = useBench((state) => state.side);
  const side = viewSide ?? storedSide;
  const storedMirror = useBench((state) => state.mirror);
  const mirror = viewMirror ?? storedMirror;
  const markerRef=useRef<{x:number;y:number}|null>(null);
  markerRef.current=linked&&linkedCamera?.projectId===projectId?linkedCamera.cursor?.world??null:null;
  const tool = useBench((state) => state.tool);
  const selectedPart = useBench((state) => state.selectedPart);
  const selectedNail = useBench((state) => state.selectedNail);
  const selectedPin=useBench(state=>state.selectedPin);
  const selectedTrace=useBench(state=>state.selectedTrace);
  const selectedNet = useBench((state) => state.selectedNet);
  const activeOverlayId = useBench((state) => state.activeOverlayId);
  const measureA = useBench((state) => state.measureA);
  const measureB = useBench((state) => state.measureB);
  const zoomRequest = useBench((state) => state.zoomRequest);
  const selectPart = useBench((state) => state.selectPart);
  const selectNail = useBench((state) => state.selectNail);
  const selectPin=useBench(state=>state.selectPin);
  const selectTrace=useBench(state=>state.selectTrace);
  const selectNet = useBench((state) => state.selectNet);
  const setMeasurePoint = useBench((state) => state.setMeasurePoint);
  const updateOverlay = useBench((state) => state.updateOverlay);
  const setActiveOverlay = useBench((state) => state.setActiveOverlay);
  const scaleOverlay = useBench((state) => state.scaleOverlay);

  const prep = useMemo(() => (board ? prepare(board) : null), [board]);
  const padLayouts=useMemo(()=>board?surfacePadLayouts(board):null,[board]);
  const displayOutline=useMemo(()=>board?(board.outline.length>=3?board.outline:recoverOutlineLoops(board.outlineSegments??[],board.unitsPerMm).loops[0]??[]):[],[board]);
  const partVisuals=useMemo(()=>{
    if(!board)return [];
    const pinsByPart:BoardPin[][]=board.parts.map(()=>[]);
    for(const p of board.pins)if(isCopperPad(p)&&p.part>=0&&p.part<pinsByPart.length)pinsByPart[p.part].push(p);
    return board.parts.map((part,i)=>part.center||pinsByPart[i].length?componentEnvelope(part,pinsByPart[i],unitsPerMm):null);
  },[board,unitsPerMm]);
  const latest = useRef({
    board,
    prep,displayOutline,partVisuals,
    overlays,
    side,
    mirror,
    tool,
    selectedPart,
    selectedNail, selectedPin, selectedTrace,
    selectedNet,
    activeOverlayId,
    measureA,
    measureB,
    unitsPerMm,
    selectPart,
    selectNail, selectPin, selectTrace,
    selectNet,
    setMeasurePoint,
    updateOverlay,
    setActiveOverlay,
    scaleOverlay,
  });
  latest.current = {
    board,
    prep,displayOutline,partVisuals,
    overlays,
    side,
    mirror,
    tool,
    selectedPart,
    selectedNail, selectedPin, selectedTrace,
    selectedNet,
    activeOverlayId,
    measureA,
    measureB,
    unitsPerMm,
    selectPart,
    selectNail, selectPin, selectTrace,
    selectNet,
    setMeasurePoint,
    updateOverlay,
    setActiveOverlay,
    scaleOverlay,
  };

  const originX = prep ? (prep.bounds.minX + prep.bounds.maxX) / 2 : 0;

  const project = (x: number, y: number, mirrorOn = latest.current.mirror) => {
    const { w, h } = size.current;
    const wx = mirrorOn ? originX * 2 - x : x;
    return {
      x: (wx - cam.current.x) * cam.current.zoom + w / 2,
      y: (cam.current.y - y) * cam.current.zoom + h / 2,
    };
  };

  // Identical source path for gold copper and blue selection, including
  // rotation, the reflected underside, rounded and custom pad shapes.
  const projectPad=(pin:BoardPin,units:number)=>{
    const path=new Path2D(),loops=padLayouts?.get(pin)??padLoops(pin,units);
    for(const loop of loops){loop.forEach((pt,i)=>{const p=project(pin.x+pt.x,pin.y+pt.y);if(i===0)path.moveTo(p.x,p.y);else path.lineTo(p.x,p.y);});path.closePath();}
    const bounds=padBounds(loops);return {path,bounds};
  };

  const unproject = (sx: number, sy: number) => {
    const { w, h } = size.current;
    const wx = (sx - w / 2) / cam.current.zoom + cam.current.x;
    const y = cam.current.y - (sy - h / 2) / cam.current.zoom;
    const x = latest.current.mirror ? originX * 2 - wx : wx;
    return { x, y };
  };

  const publishHud = () => {
    const pct = Math.round((cam.current.zoom / Math.max(fitZoom.current, 1e-9)) * 100);
    setHud(`${pct}% · ${rotation.current}° · Pad preciso`);
  };

  const draw = () => {
    const canvas = canvasRef.current;
    const current = latest.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { w, h } = size.current;
    const nextW = Math.max(1, Math.floor(w * dpr));
    const nextH = Math.max(1, Math.floor(h * dpr));
    if (canvas.width !== nextW || canvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const technical=appearanceRef.current==="technical";
    ctx.fillStyle = current.board?(technical?"#e0e7e8":"#14212a"):PAL.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.rotate(rotation.current * Math.PI / 180);
    ctx.translate(-w / 2, -h / 2);
    const drawOverlays = (above: boolean) => {
      for (const overlay of current.overlays) {
        if (!overlay.visible || overlay.above !== above) continue;
        const image = images.current.get(overlay.id);
        if (!image || image.width === 0) continue;
        const center = project(overlay.cx, overlay.cy);
        const dw = overlay.width * cam.current.zoom;
        const dh = dw * (image.height / image.width);
        ctx.save();
        ctx.translate(center.x, center.y);
        const rotation = (current.mirror ? -overlay.rotation : overlay.rotation) * (Math.PI / 180);
        ctx.rotate(rotation);
        ctx.scale(overlay.flipX !== current.mirror ? -1 : 1, overlay.flipY ? -1 : 1);
        ctx.globalAlpha = overlay.opacity;
        ctx.drawImage(image, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
        if (current.tool === "overlay" && overlay.id === current.activeOverlayId) {
          ctx.save();
          ctx.translate(center.x, center.y);
          ctx.rotate(rotation);
          ctx.strokeStyle = PAL.nail;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(-dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        }
      }
    };

    if (!current.board || !current.prep) {
      drawOverlays(false);
      drawOverlays(true);
    if (markerRef.current) {
      const p = project(markerRef.current.x, markerRef.current.y);
      ctx.save();
      ctx.strokeStyle = "#00e5ff";
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(p.x-7,p.y);ctx.lineTo(p.x-4,p.y);ctx.moveTo(p.x+4,p.y);ctx.lineTo(p.x+7,p.y);
      ctx.moveTo(p.x,p.y-7);ctx.lineTo(p.x,p.y-4);ctx.moveTo(p.x,p.y+4);ctx.lineTo(p.x,p.y+7);
      ctx.strokeStyle="#10243a";ctx.stroke();
      ctx.strokeStyle="#00e5ff";ctx.lineWidth=1;ctx.stroke();
      ctx.restore();
    }

      return;
    }
    const { board: live, prep: ready } = current;

    if (layerRef.current.outline && current.displayOutline.length > 1) {
      ctx.beginPath();
      current.displayOutline.forEach((point, index) => {
        const p = project(point.x, point.y);
        if (index === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      if(appearanceRef.current!=="boardview"){ctx.fillStyle = technical?"#f0f4f2":PAL.fill;ctx.fill();}
    }

    drawOverlays(false);

    // Only explicit filled polygons from KiCad/JSON; no fabricated copper planes.
    for(const zone of live.copperZones??[]){
      if(layerRef.current.zones===false||!segmentLayerVisible(live,zone,layerRef.current,current.side,assignmentRef.current))continue;
      const role=segmentRole(live,zone,assignmentRef.current);
      const hot=false;
      ctx.save();ctx.beginPath();zone.points.forEach((pt,i)=>{const p=project(pt.x,pt.y);if(i===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
      ctx.closePath();ctx.fillStyle=copperColor(role,appearanceRef.current);ctx.globalAlpha=hot ? .32 : .13;if(appearanceRef.current!=="boardview")ctx.fill("evenodd");
      if(hot){ctx.strokeStyle=TRACE_SELECTION_OUTLINE;ctx.globalAlpha=1;ctx.lineWidth=1.5+2*TRACE_OUTLINE_PX;ctx.stroke();}
      ctx.strokeStyle=copperColor(role,appearanceRef.current);ctx.globalAlpha=hot ? 1 : .4;ctx.lineWidth=hot?1.5:.7;ctx.stroke();ctx.restore();
    }

    if (layerRef.current.outline && current.displayOutline.length > 1) {
      ctx.beginPath();
      current.displayOutline.forEach((point, index) => {
        const p = project(point.x, point.y);
        if (index === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.strokeStyle = technical?"#9aa9ad":PAL.outline;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    if (live.segments.length) {
      // Preserve actual layer, width and net. Current face is painted last.
      const batches = new Map<string, {path:Path2D;width:number;hot:boolean;role:LayerRole}>();
      for (const segment of live.segments) {
        if (!segmentLayerVisible(live,segment,layerRef.current,current.side,assignmentRef.current)) continue;
        const role=segmentRole(live,segment,assignmentRef.current);
        const a=project(segment.x1,segment.y1),b=project(segment.x2,segment.y2);
        const hot=false;
        const width=Math.max(.55,segment.width?segment.width*cam.current.zoom:1);
        const key=`${role}:${hot}:${width}`;
        let batch=batches.get(key);
        if(!batch){batch={path:new Path2D(),width,hot,role};batches.set(key,batch);}
        batch.path.moveTo(a.x,a.y);batch.path.lineTo(b.x,b.y);
      }
      const other:LayerRole=current.side==="bottom"?"top":"bottom";
      const near:LayerRole=current.side==="bottom"?"bottom":"top";
      const order:LayerRole[]=["graphic","unknown",other,"inner",near];
      ctx.globalAlpha=1;ctx.shadowBlur=0;ctx.lineCap="round";ctx.lineJoin="round";
      for(const hot of [false,true])for(const role of order){
        const visible=[...batches.values()].filter(batch=>batch.hot===hot&&batch.role===role);
        // Draw all casings first, so joins stay continuous without dark seams.
        if(hot)for(const batch of visible){
          ctx.strokeStyle=TRACE_SELECTION_OUTLINE;ctx.lineWidth=Math.max(1.6,batch.width)+2*TRACE_OUTLINE_PX;ctx.stroke(batch.path);
        }
        for(const batch of visible){
          ctx.strokeStyle=copperColor(role,appearanceRef.current);ctx.lineWidth=hot?Math.max(1.6,batch.width):batch.width;
          ctx.stroke(batch.path);
        }
      }
      ctx.lineWidth = 1;
    }

    // Packages sit above the mask and trace geometry. Use their stored pad
    // centres/footprint for orientation and approximate mechanical appearance.
    if(layerRef.current.components)live.parts.forEach((part,index)=>{
      if(!acceptsSide(part.side,current.side)||/^(?:v[ií]a|via)(?:\s*\d+)?$/i.test(part.name.trim()))return;
      const visual=current.partVisuals[index];if(!visual||visual.style.kind==="point")return;
      const p=project(visual.center.x,visual.center.y),q=project(visual.center.x+Math.cos(visual.angle),visual.center.y+Math.sin(visual.angle));
      const theta=Math.atan2(q.y-p.y,q.x-p.x),zoom=cam.current.zoom*current.unitsPerMm;
      const bw=Math.max(1.5,visual.w*zoom),bh=Math.max(1.4,visual.h*zoom);
      if(p.x+bw+bh<0||p.y+bw+bh<0||p.x-bw-bh>w||p.y-bw-bh>h)return;
      const selected=index===current.selectedPart&&current.selectedPin==null;
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(theta);
      const transparent=appearanceRef.current==="boardview";
      if(!transparent){ctx.fillStyle="rgba(5,20,12,.42)";ctx.fillRect(-bw/2+.8,-bh/2+.9,bw,bh);}
      ctx.fillStyle=technical?(visual.style.kind==="capacitor"?"#b6aa89":visual.style.kind==="resistor"?"#85969b":"#8498a3"):visual.style.color;ctx.strokeStyle=selected&&diagnosticRef.current.illuminate?"#006bff":technical?"#677c85":transparent?"#b8c8c6":"#17211c";ctx.lineWidth=selected?1.8:transparent?1:.6;
      if(!transparent)ctx.fillRect(-bw/2,-bh/2,bw,bh);ctx.strokeRect(-bw/2,-bh/2,bw,bh);
      if(visual.style.endCaps){
        const end=Math.min(bw*.23,Math.max(.7,bh*.42));
        const silver=ctx.createLinearGradient(0,-bh/2,0,bh/2);silver.addColorStop(0,"#e3e8e7");silver.addColorStop(.5,"#aebbb9");silver.addColorStop(1,"#c9d0cf");
        if(transparent){ctx.strokeRect(-bw/2,-bh/2,end,bh);ctx.strokeRect(bw/2-end,-bh/2,end,bh);}else{ctx.fillStyle=silver;ctx.fillRect(-bw/2,-bh/2,end,bh);ctx.fillRect(bw/2-end,-bh/2,end,bh);}
      }
      ctx.restore();
      if(bw>=18&&bh>=7){
        ctx.font=`500 ${Math.max(7,Math.min(11,bw/Math.max(3,part.name.length*.59)))}px "IBM Plex Sans", sans-serif`;
        ctx.fillStyle=technical?"#233945":transparent?"#cddad6":visual.style.kind==="capacitor"||visual.style.metal?"#19211d":"#f1f0dd";ctx.textAlign="center";ctx.textBaseline="middle";
        ctx.fillText(part.name,p.x,p.y,Math.max(5,bw*.94));
      }
    });

    // Do not draw synthetic straight-line connections between pads. They are
    // connectivity hints, not real copper geometry, and misrepresent routing.

    if (layerRef.current.pads) for (let index = 0; index < live.pins.length; index++) {
      const pin = live.pins[index];
      if (!pin || !isCopperPad(pin) || !acceptsSide(pin.side, current.side)) continue;
      const p = project(pin.x, pin.y);
      const {path,bounds}=projectPad(pin,live.unitsPerMm);
      const margin=Math.max(bounds.width,bounds.height)*cam.current.zoom;
      if (p.x < -margin || p.y < -margin || p.x > w + margin || p.y > h + margin) continue;
      const hot = false;
      const s = Math.max(1.4,.24*current.unitsPerMm*cam.current.zoom);
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.shadowColor = "transparent"; ctx.shadowBlur = 0;
      ctx.strokeStyle = technical?"#8e876e":appearanceRef.current==="boardview"?"#c5aa70":hot ? "#e11919" : "#1a2417";
      ctx.lineWidth = hot ? 1.8 : 0.85;
      ctx.shadowBlur=0;if(appearanceRef.current!=="boardview"){ctx.fillStyle="#c5aa70";ctx.fill(path);}
      ctx.clip(path);ctx.stroke(path);
      ctx.restore();
      // Larger identifying rings for the two joystick potentiometers.
      const owner = live.parts[pin.part]?.name?.toUpperCase();
      const targetNets: Record<string, string[]> = {
        SW1: ["GND", "/55", "+1V8", "/57", "NET-(R26-PAD1)"],
        SW2: ["GND", "/13", "+1V8", "/15", "NET-(R21-PAD2)"],
      };
      const normalizedNet = (pin.net || "").trim().toUpperCase();
      const padName = (pin.name || "").trim().toUpperCase();
      const isB2PotPad = (owner === "SW1" || owner === "SW2") && (padName === "B2A" || padName === "B2B");
      if (appearanceRef.current==="layers"&&owner && (targetNets[owner]?.includes(normalizedNet) || isB2PotPad)) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(9, Math.min(22, s * 1.15)), 0, Math.PI * 2);
        ctx.strokeStyle = hot ? "#e11919" : "#f5c542";
        ctx.lineWidth = 3;
        ctx.shadowBlur = 0;
        ctx.stroke();
        ctx.restore();
      }
      if (live.format.startsWith("KiCad") && pin.name && cam.current.zoom * live.unitsPerMm > 5) {
        ctx.font = `500 11px "IBM Plex Mono", monospace`;
        ctx.fillStyle = "#e7e9d8";
        ctx.textAlign = "left"; ctx.textBaseline = "bottom";
        if (!/^(?:v[ií]a|via)$/i.test(pin.name.trim())) ctx.fillText(pin.name, p.x + s / 2 + 3, p.y - s / 2 - 2);

      }
    }
    ctx.globalAlpha = 1;

    if(layerRef.current.vias)live.nails.forEach(nail=>{
      if(!acceptsSide(nail.side,current.side))return;
      const p=project(nail.x,nail.y),r=Math.max(1.5,(nail.diameter??.24*current.unitsPerMm)*cam.current.zoom/2);
      ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);if(appearanceRef.current!=="boardview"){ctx.fillStyle="#bdab77";ctx.fill();}
      ctx.strokeStyle=technical?"#938971":appearanceRef.current==="boardview"?"#bdab77":"#586349";ctx.lineWidth=.8;ctx.stroke();
      if(nail.layers?.length===2&&appearanceRef.current!=="boardview"){ctx.beginPath();ctx.arc(p.x,p.y,r*.43,0,Math.PI*2);ctx.fillStyle="#132d21";ctx.fill();}
    });

    if (layerRef.current.outline && live.outlineSegments?.length) {
      ctx.beginPath();
      for (const edge of live.outlineSegments) {
        const a = project(edge.x1, edge.y1), b = project(edge.x2, edge.y2);
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      }
      ctx.strokeStyle = technical?"#9aa9ad":PAL.outline;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    drawOverlays(true);

    // Selection is drawn last so even an opaque overlay or layer filter
    // cannot hide the selected copper. The original geometry is unchanged.
    if(diagnosticRef.current.illuminate){
    const routeNet=current.selectedNet,route=diagnosticRef.current.routeFilter;
    const blue=TRACE_SELECTED_FILL;
    ctx.save();
    ctx.globalAlpha=1;ctx.setLineDash([]);ctx.lineCap="round";ctx.lineJoin="round";
    for(const zone of live.copperZones??[]){
      if(route||!routeVisible(live,zone,current.side))continue;
      ctx.beginPath();zone.points.forEach((pt,i)=>{const p=project(pt.x,pt.y);if(i===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});ctx.closePath();
      ctx.fillStyle=blue;ctx.globalAlpha=.19;ctx.fill("evenodd");ctx.globalAlpha=1;
      ctx.strokeStyle=TRACE_SELECTION_OUTLINE;ctx.lineWidth=3.1;ctx.stroke();
      ctx.strokeStyle=blue;ctx.lineWidth=1.7;ctx.stroke();
    }
    const bluePaths=new Map<number,Path2D>();
    live.segments.forEach((segment,index)=>{
      const role=segmentRole(live,segment,assignmentRef.current);
      if(role==="graphic"||!selectionLayerVisible(live,segment,layerRef.current,current.side,assignmentRef.current)||(route?!route.segments.has(index):(!(routeNet&&segment.net===routeNet)&&index!==current.selectedTrace)))return;
      const width=Math.max(.55,segment.width?segment.width*cam.current.zoom:1);
      let path=bluePaths.get(width);if(!path){path=new Path2D();bluePaths.set(width,path);}
      const a=project(segment.x1,segment.y1),b=project(segment.x2,segment.y2);
      path.moveTo(a.x,a.y);path.lineTo(b.x,b.y);
    });
    ctx.strokeStyle=TRACE_SELECTION_OUTLINE;
    for(const [width,path] of bluePaths){ctx.lineWidth=width;ctx.stroke(path);}
    ctx.strokeStyle=blue;
    for(const [width,path] of bluePaths){ctx.lineWidth=Math.max(width*.65,width-2*TRACE_OUTLINE_PX);ctx.stroke(path);}
    live.pins.forEach((pin,index)=>{
      const hot=route?route.points.some(p=>p.kind==="pin"&&p.index===index):(routeNet&&pin.net===routeNet)||current.selectedPin===index;
      if(!hot||!isCopperPad(pin)||!acceptsSide(pin.side,current.side))return;
      const p=project(pin.x,pin.y),{path,bounds}=projectPad(pin,live.unitsPerMm);
      const margin=Math.max(bounds.width,bounds.height)*cam.current.zoom;
      if(p.x+margin<0||p.x-margin>w||p.y+margin<0||p.y-margin>h)return;
      // Fill the complete visible copper geometry, never a larger screen-space
      // dot. The outline is clipped inside so it cannot touch a neighbor.
      ctx.save();ctx.fillStyle=blue;ctx.fill(path);ctx.clip(path);
      ctx.strokeStyle=TRACE_SELECTION_OUTLINE;ctx.lineWidth=Math.min(1.15,Math.min(bounds.width,bounds.height)*cam.current.zoom*.25);ctx.stroke(path);ctx.restore();
    });
    live.nails.forEach((nail,index)=>{
      if(!(route?route.vias.has(index)||route.points.some(p=>p.kind==="nail"&&p.index===index):((routeNet&&nail.net===routeNet)||current.selectedNail===index))||!acceptsSide(nail.side,current.side))return;
      const p=project(nail.x,nail.y),r=(nail.diameter??.24*live.unitsPerMm)*cam.current.zoom/2;
      if(r<=0)return;
      const path=new Path2D();path.arc(p.x,p.y,r,0,Math.PI*2);
      if(nail.layers?.length===2){path.moveTo(p.x+r*.43,p.y);path.arc(p.x,p.y,r*.43,0,Math.PI*2);}
      ctx.save();ctx.fillStyle=blue;ctx.fill(path,"evenodd");ctx.clip(path,"evenodd");ctx.strokeStyle=TRACE_SELECTION_OUTLINE;ctx.lineWidth=Math.min(1.15,r*.3);ctx.stroke(path);ctx.restore();
    });
    ctx.restore();
    }
    if (markerRef.current) {
      const p = project(markerRef.current.x, markerRef.current.y);
      ctx.save();
      ctx.strokeStyle = "#00e5ff";
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(p.x-7,p.y);ctx.lineTo(p.x-4,p.y);ctx.moveTo(p.x+4,p.y);ctx.lineTo(p.x+7,p.y);
      ctx.moveTo(p.x,p.y-7);ctx.lineTo(p.x,p.y-4);ctx.moveTo(p.x,p.y+4);ctx.lineTo(p.x,p.y+7);
      ctx.strokeStyle="#10243a";ctx.stroke();
      ctx.strokeStyle="#00e5ff";ctx.lineWidth=1;ctx.stroke();
      ctx.restore();
    }


    if (current.measureA) {
      const a = project(current.measureA.x, current.measureA.y);
      ctx.fillStyle = PAL.hot;
      ctx.beginPath();
      ctx.arc(a.x, a.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (current.measureB) {
        const b = project(current.measureB.x, current.measureB.y);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = PAL.hot;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(b.x, b.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
        const dx = current.measureB.x - current.measureA.x;
        const dy = current.measureB.y - current.measureA.y;
        const label = formatSpan(Math.hypot(dx, dy), current.unitsPerMm);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2 - 10;
        ctx.font = `500 12px "IBM Plex Sans", sans-serif`;
        const width = ctx.measureText(label).width + 12;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(mx - width / 2, my - 14, width, 20);
        ctx.fillStyle = PAL.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, mx, my - 4);
      }
    }
  };

  const requestDraw = () => {
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      draw();
    });
  };

  useEffect(() => { requestDraw(); }, [layers,layerAssignments]);

  useEffect(()=>{
    const canvas=flowCanvas.current;if(!canvas)return;
    let raf=0,last=0;
    const paint=(ms:number)=>{
      const ctx=canvas.getContext("2d");if(!ctx)return;
      const {w,h}=size.current,dpr=Math.min(2,window.devicePixelRatio||1);
      if(canvas.width!==Math.max(1,Math.floor(w*dpr))||canvas.height!==Math.max(1,Math.floor(h*dpr))){canvas.width=Math.max(1,Math.floor(w*dpr));canvas.height=Math.max(1,Math.floor(h*dpr));}
      if(ms-last>=32){last=ms;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
        const current=latest.current,board=current.board;
        if(board){ctx.save();ctx.translate(w/2,h/2);ctx.rotate(rotation.current*Math.PI/180);ctx.translate(-w/2,-h/2);ctx.lineCap="round";ctx.lineJoin="round";
          for(const span of diagnosticRef.current.flowSpans){const seg=board.segments[span.index];if(!seg||!selectionLayerVisible(board,seg,layerRef.current,current.side,assignmentRef.current))continue;
            const a=project(seg.x1,seg.y1),b=project(seg.x2,seg.y2),width=Math.max(.55,seg.width?seg.width*cam.current.zoom:1);
            if(Math.max(a.x,b.x)<-20||Math.min(a.x,b.x)>w+20||Math.max(a.y,b.y)<-20||Math.min(a.y,b.y)>h+20)continue;
            for(const [t,u] of pulseRanges(span,ms/1000)){ctx.beginPath();ctx.moveTo(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t);ctx.lineTo(a.x+(b.x-a.x)*u,a.y+(b.y-a.y)*u);ctx.strokeStyle="rgba(52,255,110,.32)";ctx.lineWidth=width;ctx.stroke();ctx.strokeStyle="#52ff6b";ctx.lineWidth=width*.75;ctx.stroke();}
          }
          const route=diagnosticRef.current.routeFilter,net=current.selectedNet;
          ctx.globalAlpha=padPulseOpacity(ms/1000);ctx.fillStyle="#52ff6b";
          for(const [index,pin] of board.pins.entries()){
            const hot=route?route.points.some(p=>p.kind==="pin"&&p.index===index):Boolean(net&&pin.net===net)||current.selectedPin===index;
            if(!hot||!isCopperPad(pin)||!acceptsSide(pin.side,current.side))continue;
            const {path,bounds}=projectPad(pin,board.unitsPerMm),p=project(pin.x,pin.y),margin=Math.max(bounds.width,bounds.height)*cam.current.zoom;
            if(p.x+margin<0||p.x-margin>w||p.y+margin<0||p.y-margin>h)continue;
            ctx.fill(path);ctx.save();ctx.clip(path);ctx.globalAlpha=.9;ctx.strokeStyle=TRACE_SELECTION_OUTLINE;ctx.lineWidth=Math.min(1.15,Math.min(bounds.width,bounds.height)*cam.current.zoom*.25);ctx.stroke(path);ctx.restore();
          }
          for(const [index,v] of board.nails.entries()){
            const hot=route?route.vias.has(index)||route.points.some(p=>p.kind==="nail"&&p.index===index):Boolean(net&&v.net===net)||current.selectedNail===index;
            if(!hot||!acceptsSide(v.side,current.side))continue;
            const p=project(v.x,v.y),r=(v.diameter??.24*board.unitsPerMm)*cam.current.zoom/2;
            if(r<=0||p.x+r<0||p.x-r>w||p.y+r<0||p.y-r>h)continue;
            const path=new Path2D();path.arc(p.x,p.y,r,0,Math.PI*2);if(v.layers?.length===2){path.moveTo(p.x+r*.43,p.y);path.arc(p.x,p.y,r*.43,0,Math.PI*2);}
            ctx.fill(path,"evenodd");ctx.save();ctx.clip(path,"evenodd");ctx.globalAlpha=.9;ctx.strokeStyle=TRACE_SELECTION_OUTLINE;ctx.lineWidth=Math.min(1.15,r*.3);ctx.stroke(path);ctx.restore();
          }
          ctx.restore();}
      }
      raf=requestAnimationFrame(paint);
    };
    if(flowEnabled&&(flowSpans.length||selectedNet||selectedPin!=null||selectedNail!=null||routeFilter))raf=requestAnimationFrame(paint);else canvas.getContext("2d")?.clearRect(0,0,canvas.width,canvas.height);
    return()=>{cancelAnimationFrame(raf);canvas.getContext("2d")?.clearRect(0,0,canvas.width,canvas.height);};
  },[flowEnabled,flowSpans,board,selectedNet,selectedPin,selectedNail,routeFilter]);
  const fitBox = (box: Bounds, pad = 0.86, remember = false) => {
    const { w, h } = size.current;
    if (w < 8 || h < 8) return;
    const bw = Math.max(1e-6, box.maxX - box.minX);
    const bh = Math.max(1e-6, box.maxY - box.minY);
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const swapped = Math.abs(rotation.current % 180) === 90;
    cam.current.zoom = Math.min(((swapped ? h : w) * pad) / bw, ((swapped ? w : h) * pad) / bh);
    const mx = latest.current.mirror ? originX * 2 - cx : cx;
    cam.current.x = mx;
    cam.current.y = cy;
    if (remember) fitZoom.current = cam.current.zoom;
    publishHud();
    requestDraw();
  };

  const emitCamera=(point=markerRef.current)=>{
    const state=linkedRef.current;
    if(!state.linked||!state.onCameraSync||size.current.w<8||size.current.h<8)return;
    markerRef.current=point;
    const snapshot=captureCamera(state.projectId,state.pane,cam.current,size.current,latest.current.mirror,originX,rotation.current,point,fitZoom.current);
    state.snapshot=snapshot;
    state.onCameraSync(snapshot);
    requestDraw();
  };
  const applyCamera=(snapshot:LinkedCamera)=>{
    if(snapshot.projectId!==linkedRef.current.projectId||size.current.w<8||size.current.h<8)return;
    const pose=followCamera(snapshot,size.current,latest.current.mirror,originX);
    cam.current=pose.cam;rotation.current=pose.rotation;fitZoom.current=snapshot.fitZoom;markerRef.current=snapshot.cursor?.world??null;
    userMoved.current=true;publishHud();requestDraw();
  };
  const fit = () => {
    userMoved.current = false;
    if (!latest.current.prep) return;
    fitBox(latest.current.prep.bounds, 0.9, true);
    emitCamera();
  };
  useEffect(()=>{
    if(!linked||!linkedCamera||linkedCamera.projectId!==projectId||linkedCamera.source===pane)return;
    applyCamera(linkedCamera);
  },[linked,linkedCamera,projectId,pane,mirror]);

  const zoomAt=(factor:number,world:{x:number;y:number},screen:{x:number;y:number})=>{
    const zoom=Math.min(800,Math.max(0.0002,cam.current.zoom*factor));
    cam.current=anchorCameraPoint(world,screen,zoom,size.current,latest.current.mirror,originX,rotation.current);
    userMoved.current=true;
    emitCamera(world);publishHud();requestDraw();
  };

  useImperativeHandle(ref, () => ({
    fit,
    rotateBy: (degrees) => {
      rotation.current = (rotation.current + degrees + 360) % 360;
      if (latest.current.prep) fitBox(latest.current.prep.bounds, 0.9, true);
      else { publishHud(); requestDraw(); }
      emitCamera();
    },
    zoomBy: (factor) => {
      const {w,h}=size.current,marker=markerRef.current;
      const world=marker??unproject(w/2,h/2);
      const screen=projectCameraPoint(world,cam.current,size.current,latest.current.mirror,originX,rotation.current);
      const target={x:Math.min(w-20,Math.max(20,screen.x)),y:Math.min(h-20,Math.max(20,screen.y))};
      zoomAt(factor,world,target);
    },
    panBy: (dx, dy) => {
      const marker=markerRef.current;
      const screen=marker?project(marker.x,marker.y):null;
      cam.current.x -= dx / cam.current.zoom;
      cam.current.y += dy / cam.current.zoom;
      userMoved.current = true;
      emitCamera(screen?unproject(screen.x,screen.y):null);
      requestDraw();
    },
  }));

  const fitted = useRef<string | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const applySize = () => {
      const rect = wrap.getBoundingClientRect();
      if (Math.abs(rect.width - size.current.w) < 1 && Math.abs(rect.height - size.current.h) < 1 && size.current.w > 8) {
        return;
      }
      size.current = { w: rect.width, h: rect.height };
      const key = projectId ?? "";
      const state=linkedRef.current,snapshot=state.snapshot;
      if(state.linked&&snapshot?.projectId===projectId&&rect.width>8&&rect.height>8){
        // Recompute anchor against the new actual viewport size, not stale pixel deltas.
        applyCamera(snapshot);
        if(snapshot.source===state.pane)emitCamera(snapshot.cursor?.world??null);
      } else if (rect.width > 8 && rect.height > 8 && latest.current.prep && !userMoved.current) {
        fitted.current = key;
        fitBox(latest.current.prep.bounds, 0.9, true);
        if(state.linked&&state.pane==="front")emitCamera();
      } else requestDraw();
    };
    const observer = new ResizeObserver(applySize);
    observer.observe(wrap);
    applySize();
    return () => observer.disconnect();
  }, [projectId]);

  useEffect(() => {
    userMoved.current = false;
    rotation.current = 0;
    fitted.current = null;
    if (!prep || size.current.w < 8) return;
    fitted.current = projectId ?? "";
    const state=linkedRef.current;
    if(state.linked&&state.snapshot?.projectId===projectId)applyCamera(state.snapshot);
    else {
      fitBox(prep.bounds, 0.9, true);
      if(state.linked&&state.pane==="front")emitCamera();
    }
  }, [projectId, prep]);

  // Opening the split view uses the current front camera, not a stale prior split.
  useEffect(()=>{
    if(!linked||pane!=="front"||!prep)return;
    const rect=wrapRef.current?.getBoundingClientRect();
    if(rect&&rect.width>8&&rect.height>8){
      size.current={w:rect.width,h:rect.height};
      if(!userMoved.current)fitBox(prep.bounds,.9,true);
      emitCamera();
    }
  },[linked,pane,projectId,prep]);

  useEffect(() => {
    images.current.clear();
    let cancel = false;
    for (const overlay of overlays) {
      const url = urls[overlay.id];
      if (!url) continue;
      const image = new Image();
      image.onload = () => {
        if (cancel) return;
        images.current.set(overlay.id, image);
        if (!latest.current.prep && image.width > 0) {
          const aspect = image.height / image.width;
          const halfW = overlay.width / 2;
          const halfH = (overlay.width * aspect) / 2;
          fitBox(
            {
              minX: overlay.cx - halfW,
              minY: overlay.cy - halfH,
              maxX: overlay.cx + halfW,
              maxY: overlay.cy + halfH,
            },
            0.9,
            true,
          );
        } else requestDraw();
      };
      image.src = url;
    }
    return () => {
      cancel = true;
    };
  }, [overlays, urls, projectId]);

  useEffect(() => {
    if (!prep || zoomRequest.token === 0 || (linkedRef.current.linked&&linkedRef.current.pane==="rear")) return;
    if (zoomRequest.target === "board") fit();
    else {
      const box = prep.parts[zoomRequest.target];
      if (box) {fitBox(box, 0.72);emitCamera({x:box.cx,y:box.cy});}
    }
  }, [zoomRequest.token]);

  useEffect(() => {
    requestDraw();
  }, [board, overlays, side, mirror, tool, selectedPart, selectedNail, selectedPin, selectedTrace, selectedNet, activeOverlayId, measureA, measureB, urls, linkedCamera, appearance,illuminate,routeFilter]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const point = screenPoint(event.clientX - rect.left, event.clientY - rect.top);
      const sx = point.sx;
      const sy = point.sy;
      const current = latest.current;
      if (current.tool === "overlay" && current.activeOverlayId && (event.altKey || event.shiftKey)) {
        current.scaleOverlay(Math.exp(-event.deltaY * 0.001));
        return;
      }
      const before = unproject(sx, sy);
      const factor = Math.exp(-event.deltaY * 0.00115);
      zoomAt(factor,before,{x:event.clientX-rect.left,y:event.clientY-rect.top});
      setCursor(`${formatMm(before.x, latest.current.unitsPerMm)} , ${formatMm(before.y, latest.current.unitsPerMm)} mm`);
      setHover(null);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [originX]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.code === "Space") space.current = true;
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") space.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  useEffect(() => {
    void document.fonts.ready.then(() => requestDraw());
  }, [board]);

  const screenPoint = (sx: number, sy: number) => {
    const dx = sx - size.current.w / 2, dy = sy - size.current.h / 2;
    const angle = -rotation.current * Math.PI / 180;
    return { sx: dx * Math.cos(angle) - dy * Math.sin(angle) + size.current.w / 2, sy: dx * Math.sin(angle) + dy * Math.cos(angle) + size.current.h / 2 };
  };

  const localPoint = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return screenPoint(event.clientX - (rect?.left ?? 0), event.clientY - (rect?.top ?? 0));
  };

  const hitOverlay = (sx: number, sy: number) => {
    const current = latest.current;
    for (let index = current.overlays.length - 1; index >= 0; index--) {
      const overlay = current.overlays[index];
      if (!overlay?.visible) continue;
      const image = images.current.get(overlay.id);
      if (!image || image.width === 0) continue;
      const center = project(overlay.cx, overlay.cy);
      const dx = sx - center.x;
      const dy = sy - center.y;
      const rotation = (current.mirror ? -overlay.rotation : overlay.rotation) * (Math.PI / 180);
      const cos = Math.cos(-rotation);
      const sin = Math.sin(-rotation);
      let lx = dx * cos - dy * sin;
      let ly = dx * sin + dy * cos;
      if (overlay.flipX !== current.mirror) lx = -lx;
      if (overlay.flipY) ly = -ly;
      const dw = overlay.width * cam.current.zoom;
      const dh = dw * (image.height / image.width);
      if (Math.abs(lx) <= dw / 2 && Math.abs(ly) <= dh / 2) return overlay.id;
    }
    return null;
  };

  const pinch=useRef<{dist:number;mid:{sx:number;sy:number}}|null>(null);
  const drag = useRef<{
    pointer: number;
    sx: number;
    sy: number;
    moved: boolean;
    mode: "pan" | "overlay";
    overlayId: string | null;
    lastX: number;
    lastY: number;
  } | null>(null);

  return (
    <div ref={wrapRef} className="relative min-h-0 min-w-0 flex-1 bg-white xe-workspace-black">
      <canvas
        ref={canvasRef}
        className="h-full w-full touch-none cursor-crosshair"
        role="application"
        aria-label="Vista de la placa"
        onPointerDown={(event) => {
          const point = localPoint(event);
          pointers.current.set(event.pointerId, point);
          emitCamera(unproject(point.sx,point.sy));
          if(pointers.current.size===2){
            const [a,b]=[...pointers.current.values()];
            pinch.current={dist:Math.hypot(a.sx-b.sx,a.sy-b.sy),mid:{sx:(a.sx+b.sx)/2,sy:(a.sy+b.sy)/2}};
            if(drag.current)drag.current.moved=true;
            event.currentTarget.setPointerCapture(event.pointerId);
            return;
          }
          const overlayId = latest.current.tool === "overlay" ? hitOverlay(point.sx, point.sy) : null;
          if (overlayId) latest.current.setActiveOverlay(overlayId);
          drag.current = {
            pointer: event.pointerId,
            sx: point.sx,
            sy: point.sy,
            moved: false,
            mode: space.current || event.button === 1 || !overlayId ? "pan" : "overlay",
            overlayId,
            lastX: point.sx,
            lastY: point.sy,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const point = localPoint(event);
          if(pointers.current.has(event.pointerId))pointers.current.set(event.pointerId,point);
          if(pointers.current.size===2&&pinch.current){
            const [a,b]=[...pointers.current.values()];
            const dist=Math.hypot(a.sx-b.sx,a.sy-b.sy),mid={sx:(a.sx+b.sx)/2,sy:(a.sy+b.sy)/2},prev=pinch.current;
            if(prev.dist>0&&dist>0){
              const world=unproject(prev.mid.sx,prev.mid.sy);
              const p=rotateScreenPoint({x:mid.sx,y:mid.sy},size.current,rotation.current);
              zoomAt(dist/prev.dist,world,p);
              pinch.current={dist,mid};
              if(drag.current)drag.current.moved=true;
              setHover(null);
            }
            return;
          }
          const active=drag.current;
          if(active&&active.pointer===event.pointerId){
            const dx=point.sx-active.sx,dy=point.sy-active.sy;
            if(!active.moved&&Math.hypot(dx,dy)>4){active.moved=true;userMoved.current=true;}
            if(active.moved){
              if(active.mode==="overlay"&&active.overlayId){
                const overlay=latest.current.overlays.find(item=>item.id===active.overlayId);
                if(overlay){
                  const previous=unproject(active.lastX,active.lastY),next=unproject(point.sx,point.sy);
                  latest.current.updateOverlay(overlay.id,{cx:overlay.cx+next.x-previous.x,cy:overlay.cy+next.y-previous.y});
                }
              }else{
                cam.current.x-=(point.sx-active.lastX)/cam.current.zoom;
                cam.current.y+=(point.sy-active.lastY)/cam.current.zoom;
                requestDraw();
              }
              active.lastX=point.sx;active.lastY=point.sy;
              const world=unproject(point.sx,point.sy);
              emitCamera(world);
              setCursor(`${formatMm(world.x,unitsPerMm)} , ${formatMm(world.y,unitsPerMm)} mm`);
              setHover(null);
              return;
            }
          }
          const world=unproject(point.sx,point.sy);
          emitCamera(world);
          setCursor(`${formatMm(world.x, unitsPerMm)} , ${formatMm(world.y, unitsPerMm)} mm`);
          if (latest.current.board && latest.current.prep && latest.current.tool !== "overlay") {
            const hit = pickAt(
              latest.current.board,
              latest.current.prep,
              world.x,
              world.y,
              latest.current.side as ViewSide,
              10 / cam.current.zoom,
            );
            const part = hit.part != null ? latest.current.board.parts[hit.part] : null;
            const pin = hit.pin != null ? latest.current.board.pins[hit.pin] : null;
            const currentBoard=latest.current.board;
            const picked=pickTraceSegment(currentBoard,world.x,world.y,11/cam.current.zoom,s=>eligibleTrace(currentBoard,s,latest.current.side));
            const layerLabel=picked?traceLayerLabel(currentBoard,picked,assignmentRef.current):"";
            const detail=picked?[picked.net,layerLabel,picked.width?formatMm(picked.width,currentBoard.unitsPerMm)+" mm":""].filter(Boolean).join(" · "):"";
            const label=pin?[part?.name,pin.name,pin.net].filter(Boolean).join(" · "):detail||part?.name||"";
            const rect=canvasRef.current?.getBoundingClientRect();
            setHover(label?{sx:event.clientX-(rect?.left??0),sy:event.clientY-(rect?.top??0),label}:null);
          } else setHover(null);

        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId);
          const active = drag.current;
          if(pinch.current){
            pinch.current=null;
            const remaining=[...pointers.current.entries()][0];
            drag.current=remaining?{pointer:remaining[0],sx:remaining[1].sx,sy:remaining[1].sy,lastX:remaining[1].sx,lastY:remaining[1].sy,moved:true,mode:"pan",overlayId:null}:null;
            return;
          }
          drag.current = null;
          if (!active || active.moved || event.button === 1) return;
          const point = localPoint(event);
          const world = unproject(point.sx, point.sy);
          emitCamera(world);
          const current = latest.current;
          if (current.tool === "measure" && current.board && current.prep) {
            const hit = pickAt(current.board, current.prep, world.x, world.y, current.side, 12 / cam.current.zoom);
            const pin = hit.pin != null ? current.board.pins[hit.pin] : null;
            const nail = hit.nail != null ? current.board.nails[hit.nail] : null;
            current.setMeasurePoint(pin ? { x: pin.x, y: pin.y } : nail ? { x: nail.x, y: nail.y } : world);
            return;
          }
          if (!current.board || !current.prep || current.tool === "overlay") return;
          const liveBoard=current.board;
          const copper=pickBoardCopper(liveBoard,world.x,world.y,cam.current.zoom,{
            pin:(p,i)=>acceptsSide(p.side,current.side)&&(layerRef.current.pads!==false||i===current.selectedPin||Boolean(current.selectedNet&&p.net===current.selectedNet)),
            nail:(p,i)=>acceptsSide(p.side,current.side)&&(layerRef.current.vias!==false||i===current.selectedNail||Boolean(current.selectedNet&&p.net===current.selectedNet)),
            trace:(s,i)=>eligibleTrace(liveBoard,s,current.side)||(i===current.selectedTrace&&selectionLayerVisible(liveBoard,s,layerRef.current,current.side,assignmentRef.current)),
            tracePriority:s=>{const r=drawingFace(liveBoard,s,assignmentRef.current);return r===current.side?0:r==="inner"?1:2;}
          });
          if(copper)diagnosticRef.current.onCopperPoint?.({kind:copper.kind,index:copper.index});
          if(copper?.kind==="pin")current.selectPin(copper.index);
          else if(copper?.kind==="nail")current.selectNail(copper.index);
          else if(copper?.kind==="trace")current.selectTrace(copper.index);
          else {
            const hit=pickAt(liveBoard,current.prep,world.x,world.y,current.side,0);
            current.selectPart(hit.part);current.selectNet(null);
          }
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId);
          pinch.current=null;
          drag.current = null;
        }}
        onPointerLeave={()=>{if(!drag.current)setHover(null);}}
        onDoubleClick={(event) => {
          const point = localPoint(event);
          const world = unproject(point.sx, point.sy);
          const current = latest.current;
          if (!current.board || !current.prep) return;
          const hit = pickAt(current.board, current.prep, world.x, world.y, current.side, 10 / cam.current.zoom);
          if (hit.part != null) {
            const box = current.prep.parts[hit.part];
            if (box) {fitBox(box, 0.7);emitCamera({x:box.cx,y:box.cy});}
          } else fit();
        }}
        onContextMenu={(event) => event.preventDefault()}
      />
      <canvas ref={flowCanvas} aria-hidden="true" className="xe-flow-overlay pointer-events-none absolute inset-0 h-full w-full"/>
      {hover ? (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[15px] font-bold leading-snug text-slate-900 shadow-lg"
          style={{ left: Math.min(hover.sx + 14, size.current.w - 160), top: hover.sy + 14 }}
        >
          {hover.label}
        </div>
      ) : null}
      <div className="pointer-events-none absolute bottom-2 left-3 font-mono text-xs text-muted">{hud}</div>
      <div className="pointer-events-none absolute right-3 bottom-2 font-mono text-xs text-muted">{linked&&linkedCamera?.projectId===projectId&&linkedCamera.cursor?`${formatMm(linkedCamera.cursor.world.x,unitsPerMm)} , ${formatMm(linkedCamera.cursor.world.y,unitsPerMm)} mm`:cursor}</div>
    </div>
  );
}
