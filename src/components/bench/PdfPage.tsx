import {useEffect,useRef,useState} from "react";
import type {PDFPageProxy,RenderTask} from "pdfjs-dist";
import type {TextRegion} from "@/lib/bench/translation";
import {fitPage,overviewScale,visiblePdfCrop,type PdfCrop,type Size} from "@/lib/bench/pdf-quality";
import type {SchematicMatch} from "@/lib/bench/schematic-link";
import {TextOverlay} from "./TextOverlay";

export function PdfPage({sheet,zoom,pan,regions,dimensions,alt,matches=[]}:{sheet:PDFPageProxy;zoom:number;pan:{x:number;y:number};regions:TextRegion[];dimensions:Size;alt:string;matches?:SchematicMatch[]}){
  const area=useRef<HTMLDivElement>(null);
  const overview=useRef<HTMLCanvasElement>(null);
  const detail=useRef<HTMLCanvasElement>(null);
  const [size,setSize]=useState<Size>({width:0,height:0});
  const [ready,setReady]=useState(false);
  const [error,setError]=useState("");
  const [crop,setCrop]=useState<PdfCrop|null>(null);
  const page=sheet.getViewport({scale:1});
  const scale=fitPage(page,size)*zoom;
  useEffect(()=>{
    const node=area.current;if(!node)return;
    const resize=()=>setSize({width:node.clientWidth,height:node.clientHeight});
    const observer=new ResizeObserver(resize);observer.observe(node);resize();
    return()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const canvas=overview.current;if(!canvas)return;
    let cancelled=false;
    setReady(false);setError("");setCrop(null);
    const viewport=sheet.getViewport({scale:overviewScale(page)});
    // Round, rather than allowing a floating-point epsilon to add a pixel.
    canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
    const ctx=canvas.getContext("2d");if(!ctx)return;
    let task:RenderTask;
    try {task=sheet.render({canvas,canvasContext:ctx,viewport,background:"#ffffff"});}catch(e){setError(e instanceof Error?e.message:"No pude renderizar esta página.");return;}
    task.promise.then(()=>{if(!cancelled)setReady(true);}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"No pude renderizar esta página.");});
    return()=>{cancelled=true;task.cancel();};
  },[sheet]);
  useEffect(()=>{
    if(!ready)return;
    const next=visiblePdfCrop(page,size,scale,pan,window.devicePixelRatio||1);
    if(!next){setCrop(null);return;}
    let cancelled=false;let task:RenderTask|undefined;
    const timeout=window.setTimeout(()=>{
      if(cancelled)return;
      const canvas=document.createElement("canvas");
      canvas.width=next.pixelWidth;canvas.height=next.pixelHeight;
      const ctx=canvas.getContext("2d");if(!ctx)return;
      // Render original PDF vectors at the current zoom, translating into
      // only the visible tile. No enormous off-screen full-page bitmap.
      const viewport=sheet.getViewport({scale:next.scale});
      try {task=sheet.render({canvas,canvasContext:ctx,viewport,transform:[1,0,0,1,-next.x*next.scale,-next.y*next.scale],background:"#ffffff"});}catch(e){console.warn("Detalle PDF:",e);return;}
      task.promise.then(()=>{
        if(cancelled||!detail.current)return;
        const target=detail.current;
        target.width=canvas.width;target.height=canvas.height;
        target.getContext("2d")?.drawImage(canvas,0,0);
        setCrop(next);
      }).catch(e=>{if(!cancelled&&e?.name!=="RenderingCancelledException")console.warn("Detalle PDF:",e);});
    },120);
    return()=>{cancelled=true;clearTimeout(timeout);task?.cancel();};
  },[sheet,ready,size.width,size.height,scale,pan.x,pan.y]);
  const percent=(n:number,total:number)=>n/total*100+"%";
  return <div ref={area} className="pointer-events-none absolute inset-0" aria-label={alt}>
    <div data-schematic-page className="absolute overflow-hidden bg-white" style={{width:page.width*scale,height:page.height*scale,left:"50%",top:"50%",transform:`translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px)`,containerType:"inline-size"}}>
      <canvas ref={overview} data-pdf-quality="overview-4k" className="absolute inset-0 h-full w-full" style={{visibility:ready?"visible":"hidden"}} />
      <canvas ref={detail} data-pdf-quality="detail" className="absolute" style={crop?{left:percent(crop.x,page.width),top:percent(crop.y,page.height),width:percent(crop.width,page.width),height:percent(crop.height,page.height)}:{display:"none"}} />
      <TextOverlay regions={regions} {...dimensions}/>
      {matches.map((m,i)=><div key={i} title={m.text} className="pointer-events-none absolute rounded-sm border-2 border-blue-600 bg-blue-400/30" style={{left:percent(m.x,1),top:percent(m.y,1),width:percent(m.width,1),height:percent(m.height,1),minWidth:4,minHeight:4,boxShadow:"0 0 0 2px rgba(0,107,255,.15)"}}/>)}
    </div>
    {!ready&&<p className="absolute top-3 left-3 rounded bg-bg-elevated px-3 py-2 text-sm text-fg">{error||"Preparando página 4K…"}</p>}
  </div>;
}
