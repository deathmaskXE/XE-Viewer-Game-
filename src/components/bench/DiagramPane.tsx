import { useEffect, useRef, useState } from "react";
import { Languages, LocateFixed, Minus, Plus, X, Columns2, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PsdViewer } from "@/components/bench/PsdViewer";
import { FittedImage } from "./FittedImage";
import {pdfTextBoxes,matchBoxes,knownLabelAt,type SchematicMatch,type SchematicBox} from "@/lib/bench/schematic-link";
import {fitPage} from "@/lib/bench/pdf-quality";
import {readImageText} from "@/lib/bench/translation";
import { PdfPage } from "./PdfPage";
import type { PDFDocumentProxy, PDFPageProxy, PDFDocumentLoadingTask } from "pdfjs-dist";
import type { TextRegion } from "@/lib/bench/translation";
import { TranslationPanel } from "@/components/bench/TranslationPanel";

import type { DiagramRecord } from "@/lib/bench/model";

export function DiagramPane({
  diagram,
  url,
  onClose,
  layout,
  onLayoutChange,
  linkedReference,linkedNet,linkLabels,onLinkSelect,
}: {
  diagram: DiagramRecord;
  url: string;
  onClose: () => void;
  layout: "full" | "split";
  onLayoutChange: (layout: "full" | "split") => void;
  linkedReference?:string;linkedNet?:string;linkLabels?:Set<string>;onLinkSelect?:(label:string)=>void;
}) {
  const photoshop =
    diagram.mime.includes("photoshop") || /\.(psd|psb)$/i.test(diagram.name);
  const pdf = diagram.mime.includes("pdf") || diagram.name.toLowerCase().endsWith(".pdf");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [translationOpen, setTranslationOpen] = useState(false);
  const [regions, setRegions] = useState<TextRegion[]>([]);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [page, setPage] = useState(1);
  const [pdfQuery, setPdfQuery] = useState("");
  const [pdfSearching, setPdfSearching] = useState(false);
  const [pdfMatches, setPdfMatches] = useState<SchematicMatch[]>([]);
  const [link,setLink]=useState(true),[linkMode,setLinkMode]=useState<"ref"|"net">("ref");
  const [pageWords,setPageWords]=useState<SchematicBox[]>([]),[activeMarks,setActiveMarks]=useState<SchematicMatch[]>([]);
  const pageCache=useRef(new Map<number,SchematicBox[]>()),ocrCache=useRef(new Map<number,SchematicBox[]>());
  const linkedQuery=linkMode==="net"?(linkedNet||linkedReference||""):(linkedReference||linkedNet||"");
  const [pdfSearchNotice, setPdfSearchNotice] = useState("");
  const searchToken = useRef(0);
  const [pdfPages, setPdfPages] = useState(1);
  const [pdfError, setPdfError] = useState("");
  const [pdfDocument,setPdfDocument]=useState<PDFDocumentProxy|null>(null);
  const [pdfSheet,setPdfSheet]=useState<PDFPageProxy|null>(null);
  const zoomRef=useRef(zoom);zoomRef.current=zoom;
  const panRef=useRef(pan);panRef.current=pan;
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const imageArea = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const area = imageArea.current;
    if (!area) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const previous=zoomRef.current;
      const next=Math.min(16,Math.max(0.25,previous*Math.exp(-event.deltaY*0.001)));
      const bounds=area.getBoundingClientRect();
      const x=event.clientX-bounds.left-bounds.width/2,y=event.clientY-bounds.top-bounds.height/2;
      const current=panRef.current,r=next/previous;
      const nextPan={x:x-(x-current.x)*r,y:y-(y-current.y)*r};
      zoomRef.current=next;panRef.current=nextPan;
      setZoom(next);setPan(nextPan);
    };
    area.addEventListener("wheel", onWheel, { passive: false });
    return () => area.removeEventListener("wheel", onWheel);
  }, [diagram.id, pdf, photoshop]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setTranslationOpen(false);
    setRegions([]);
    setPage(1);
    setPdfQuery(""); setPdfMatches([]); setActiveMarks([]);setPdfSearchNotice(""); searchToken.current++;pageCache.current.clear();ocrCache.current.clear();setPageWords([]);
    setDimensions({ width: 0, height: 0 });
  }, [diagram.id]);

  useEffect(() => {
    if(!pdf)return;
    let cancelled=false;let task:PDFDocumentLoadingTask|undefined;
    setPdfDocument(null);setPdfSheet(null);setPdfError("");
    void (async()=>{
      const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc=(await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")).default;
      const response=await fetch(url);
      if(!response.ok)throw new Error("No pude abrir el PDF.");
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(cancelled)return;
      task=pdfjs.getDocument({data:bytes});
      const document=await task.promise;
      if(!cancelled){setPdfDocument(document);setPdfPages(document.numPages);}
    })().catch(e=>{if(!cancelled)setPdfError(e instanceof Error?e.message:"No pude abrir el PDF.");});
    return()=>{cancelled=true;void task?.destroy().catch(()=>{});};
  },[pdf,url]);
  useEffect(()=>{
    if(!pdfDocument)return;
    let cancelled=false;setPdfSheet(null);setPdfError("");
    pdfDocument.getPage(page).then(sheet=>{if(!cancelled)setPdfSheet(sheet);}).catch(e=>{if(!cancelled)setPdfError(e instanceof Error?e.message:"No pude abrir la página.");});
    return()=>{cancelled=true;};
  },[pdfDocument,page]);

  const loadWords=async(document:PDFDocumentProxy,number:number)=>{
    const cached=pageCache.current.get(number);if(cached)return cached;
    const sheet=await document.getPage(number),content=await sheet.getTextContent();
    const boxes=pdfTextBoxes(content.items.filter((i):i is Extract<typeof i,{str:string}>=>"str" in i),sheet.getViewport({scale:1}));
    pageCache.current.set(number,boxes);return boxes;
  };
  useEffect(()=>{
    if(!pdfDocument)return;let cancel=false;
    loadWords(pdfDocument,page).then(words=>{if(!cancel)setPageWords([...words,...(ocrCache.current.get(page)??[])]);}).catch(()=>{if(!cancel)setPageWords([]);});
    return()=>{cancel=true;};
  },[pdfDocument,page]);
  const focusMatch=async(match:SchematicMatch)=>{
    const document=pdfDocument;if(!document)return;
    const token=searchToken.current;
    const sheet=await document.getPage(match.page);if(token!==searchToken.current)return;
    const area=imageArea.current,viewport=sheet.getViewport({scale:1});
    const z=3.5,scale=area?fitPage(viewport,{width:area.clientWidth,height:area.clientHeight})*z:1;
    setPage(match.page);setZoom(z);setPan({x:(.5-match.x-match.width/2)*viewport.width*scale,y:(.5-match.y-match.height/2)*viewport.height*scale});setRegions([]);setActiveMarks([match]);
  };
  const searchPdf=async(queryText=pdfQuery)=>{
    const query=queryText.trim(),token=++searchToken.current;setPdfMatches([]);setActiveMarks([]);setPdfSearchNotice("");
    if(!query){setPdfSearching(false);return;}
    setPdfSearching(true);
    try{
      if(!pdfDocument)throw new Error("El PDF todavía se está preparando.");
      let matches:SchematicMatch[]=[],hasText=false;
      for(let number=1;number<=pdfDocument.numPages;number++){
        if(token!==searchToken.current)return;
        const words=await loadWords(pdfDocument,number);if(words.length)hasText=true;
        matches.push(...matchBoxes(words,query,number),...matchBoxes(ocrCache.current.get(number)??[],query,number,"ocr"));
      }
      if(token!==searchToken.current)return;
      setPdfMatches(matches);setPdfSearchNotice(matches.length===1?"Coincidencia exacta.":matches.length>1?`${matches.length} coincidencias exactas · elige la ubicación.`:hasText?"Sin coincidencias exactas; comprueba la referencia o usa OCR de página.":"PDF escaneado: usa OCR de página para reconocer referencias.");
      if(matches.length===1)await focusMatch(matches[0]);else if(matches.length){setActiveMarks(matches.filter(m=>m.page===page));}
    }catch(e){if(token===searchToken.current)setPdfSearchNotice(e instanceof Error?e.message:"No pude buscar en el PDF.");}
    finally{if(token===searchToken.current)setPdfSearching(false);}
  };
  useEffect(()=>{
    if(!pdfDocument||!link||!onLinkSelect)return;
    if(!linkedQuery){searchToken.current++;setPdfMatches([]);setActiveMarks([]);setPdfSearching(false);return;}
    setPdfQuery(linkedQuery);const timeout=setTimeout(()=>void searchPdf(linkedQuery),180);
    return()=>{clearTimeout(timeout);searchToken.current++;};
  },[pdfDocument,link,linkedQuery,linkMode,diagram.id,Boolean(onLinkSelect)]);
  const ocrPage=async()=>{
    if(!pdfDocument)return;const token=++searchToken.current,number=page;setPdfSearching(true);
    try{const result=await readImageText({url,name:diagram.name,mime:diagram.mime,language:"en",page:number,status:message=>{if(token===searchToken.current)setPdfSearchNotice(message);}});
      if(token!==searchToken.current)return;
      const boxes=result.regions.map(r=>({text:r.text,x:r.x/result.width,y:r.y/result.height,width:r.width/result.width,height:r.height/result.height}));ocrCache.current.set(number,boxes);
      setPageWords([...(pageCache.current.get(number)??[]),...boxes]);
      const matches=matchBoxes(boxes,pdfQuery||linkedQuery,number,"ocr");setPdfMatches(matches);setPdfSearchNotice(matches.length?"Coincidencias OCR; verifica visualmente antes de usar.":"OCR sin coincidencias; prueba otra página. No se inventan referencias.");
      if(matches.length===1)await focusMatch(matches[0]);else setActiveMarks(matches);
    }catch(e){if(token===searchToken.current)setPdfSearchNotice(e instanceof Error?e.message:"OCR no disponible.");}
    finally{if(token===searchToken.current)setPdfSearching(false);}
  };
  useEffect(() => () => { searchToken.current++; }, [url]);

  return (
    <section className="relative flex min-h-0 min-w-0 w-full flex-1 flex-col border-border bg-bg-elevated" onContextMenu={(event) => event.preventDefault()}>
      <div className="xe-diagram-toolbar flex shrink-0 items-center border-b border-border px-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{diagram.name}</h2>
        <Button size="sm" variant={layout === "full" ? "primary" : "quiet"} aria-label="Ver archivo en pantalla completa" title="Vista completa" onClick={() => onLayoutChange("full")}><Maximize2 className="size-4" /><span className="hidden sm:inline">Completa</span></Button>
        <Button size="sm" variant={layout === "split" ? "primary" : "quiet"} aria-label="Ver archivo en pantalla dividida" title="Vista dividida" onClick={() => onLayoutChange("split")}><Columns2 className="size-4" /><span className="hidden sm:inline">Dividida</span></Button>
        <Button size="sm" variant={translationOpen ? "primary" : "quiet"} aria-label="Traducir texto de la imagen" onClick={() => setTranslationOpen((value) => !value)}><Languages className="size-4" /><span className="hidden sm:inline">Traducir</span></Button>
        <Button size="icon" variant="ghost" aria-label="Alejar diagrama" onClick={() => setZoom((value) => Math.max(0.25, value / 1.25))}><Minus className="size-4" /></Button>
        <span className="w-12 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
        <Button size="icon" variant="ghost" aria-label="Acercar diagrama" onClick={() => setZoom((value) => Math.min(16, value * 1.25))}><Plus className="size-4" /></Button>
        <Button size="icon" variant="ghost" aria-label="Encuadrar diagrama" title="Encuadrar" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}><LocateFixed className="size-4" /></Button>
        <Button size="icon" variant="ghost" aria-label="Cerrar diagrama" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      {pdf ? <div className="shrink-0 border-b border-border px-2 py-1">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex shrink-0 items-center gap-2 text-xs">Página <input aria-label="Página del PDF" type="number" min={1} max={pdfPages} value={page} className="w-16 rounded border border-border bg-bg p-1" onChange={(event) => { setPage(Math.min(pdfPages, Math.max(1, Number(event.target.value) || 1))); setRegions([]); setZoom(1); setPan({ x: 0, y: 0 }); }} /> de {pdfPages}</label>
          <form className="flex min-w-0 flex-1 gap-1" onSubmit={event => { event.preventDefault(); void searchPdf(); }}>
            <input aria-label="Buscar texto en el PDF" placeholder="Buscar referencia o señal…" value={pdfQuery} onChange={event => setPdfQuery(event.target.value)} className="h-9 min-w-0 flex-1 rounded-control border border-border bg-bg px-2 text-sm" />
            <Button size="sm" type="submit" variant="primary" disabled={pdfSearching||!pdfDocument}>{pdfSearching ? "Buscando…" : "Buscar"}</Button>
          </form>
        </div>
        {onLinkSelect&&<div className="mt-1 flex flex-wrap gap-1"><Button size="sm" variant={link?"primary":"quiet"} aria-pressed={link} onClick={()=>setLink(v=>!v)}>Smart Schematic Link</Button><Button size="sm" variant={linkMode==="ref"?"primary":"quiet"} onClick={()=>setLinkMode("ref")}>Referencia</Button><Button size="sm" variant={linkMode==="net"?"primary":"quiet"} onClick={()=>setLinkMode("net")}>Red</Button><Button size="sm" variant="quiet" disabled={pdfSearching||!pdfDocument} onClick={()=>void ocrPage()}>OCR página</Button></div>}
        {pdfSearchNotice ? <p role="status" className="mt-1 text-xs text-muted">{pdfSearchNotice}</p> : null}
        {pdfMatches.length ? <div className="mesa-scroll mt-1 max-h-28 overflow-auto">{pdfMatches.map((match,i) => <button key={i} className="block min-h-11 w-full rounded-control px-2 py-2 text-left text-xs hover:bg-bg-subtle" onClick={() => void focusMatch(match)}><strong>Pág. {match.page}</strong> · {match.text} · {match.source==="ocr"?"OCR":"texto"}</button>)}</div> : null}
      </div> : null}
      {photoshop ? (
        <PsdViewer url={url} regions={regions} dimensions={dimensions} zoom={zoom} onZoom={setZoom} pan={pan} onPan={setPan} />
      ) : (
        <div
          ref={imageArea}
          className="relative min-h-0 flex-1 touch-none overflow-hidden bg-white xe-workspace-black"
          onPointerDown={(event) => {
            drag.current = { x: event.clientX, y: event.clientY, px: pan.x, py: pan.y };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            setPan({
              x: drag.current.px + event.clientX - drag.current.x,
              y: drag.current.py + event.clientY - drag.current.y,
            });
          }}
          onPointerUp={event => {
            const start=drag.current;drag.current=null;
            if(pdf&&onLinkSelect&&link&&linkLabels&&start&&Math.hypot(event.clientX-start.x,event.clientY-start.y)<5){
              const rect=imageArea.current?.querySelector("[data-schematic-page]")?.getBoundingClientRect();
              if(rect){const label=knownLabelAt(pageWords,linkLabels,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);if(label)onLinkSelect(label);}
            }
          }}
          onPointerCancel={() => { drag.current = null; }}
        >
          {pdf ? (pdfSheet ? <PdfPage key={page} sheet={pdfSheet} alt={`${diagram.name}, página ${page}`} zoom={zoom} pan={pan} regions={regions} dimensions={dimensions} matches={activeMarks.filter(m=>m.page===page)}/> : <p className="absolute left-3 top-3 rounded bg-bg-elevated p-3 text-sm text-fg">{pdfError || "Preparando página…"}</p>) : <FittedImage url={url} alt={diagram.name} zoom={zoom} pan={pan} regions={regions} dimensions={dimensions}/>}
        </div>
      )}
      {translationOpen ? <TranslationPanel url={url} name={diagram.name} mime={diagram.mime} page={page} onPage={(value) => { setPage(value); setRegions([]); }} onOverlay={(next, width, height) => { setRegions(next); setDimensions({ width, height }); }} onClose={() => setTranslationOpen(false)} /> : null}
    </section>
  );
}
