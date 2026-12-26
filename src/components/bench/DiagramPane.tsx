import { useEffect, useRef, useState } from "react";
import { Languages, LocateFixed, Minus, Plus, X, Columns2, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PsdViewer } from "@/components/bench/PsdViewer";
import { FittedImage } from "./FittedImage";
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
}: {
  diagram: DiagramRecord;
  url: string;
  onClose: () => void;
  layout: "full" | "split";
  onLayoutChange: (layout: "full" | "split") => void;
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
  const [pdfMatches, setPdfMatches] = useState<{ page: number; excerpt: string }[]>([]);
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
    setPdfQuery(""); setPdfMatches([]); setPdfSearchNotice(""); searchToken.current++;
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

  const searchPdf = async () => {
    const query = pdfQuery.trim().toLocaleLowerCase();
    const token = ++searchToken.current;
    setPdfMatches([]); setPdfSearchNotice("");
    if (!query) { setPdfSearching(false); return; }
    setPdfSearching(true);
    
    try {
      if(!pdfDocument)throw new Error("El PDF todavía se está preparando.");
      const document=pdfDocument;
      const matches: { page: number; excerpt: string }[] = [];
      let hasText = false;
      for (let number = 1; number <= document.numPages; number++) {
        if (token !== searchToken.current) break;
        const sheet = await document.getPage(number);
        const content = await sheet.getTextContent();
        const text = content.items.map(item => "str" in item ? item.str : "").join(" ");
        if (text.trim()) hasText = true;
        const found = text.toLocaleLowerCase().indexOf(query);
        if (found >= 0) matches.push({ page: number, excerpt: text.slice(Math.max(0, found - 45), found + query.length + 85) });
      }
      if (token === searchToken.current) {
        setPdfMatches(matches);
        setPdfSearchNotice(matches.length ? `${matches.length} páginas con coincidencias` : hasText ? "No hay coincidencias." : "Este PDF no contiene texto buscable; necesita OCR.");
        if (matches[0]) { setPage(matches[0].page); setZoom(1); setPan({ x: 0, y: 0 }); setRegions([]); }
      }
    } catch (error) { if (token === searchToken.current) setPdfSearchNotice(error instanceof Error ? error.message : "No pude buscar en el PDF."); }
    finally { if (token === searchToken.current) setPdfSearching(false); }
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
        {pdfSearchNotice ? <p role="status" className="mt-1 text-xs text-muted">{pdfSearchNotice}</p> : null}
        {pdfMatches.length ? <div className="mesa-scroll mt-1 max-h-28 overflow-auto">{pdfMatches.map(match => <button key={match.page} className="block min-h-11 w-full rounded-control px-2 py-2 text-left text-xs hover:bg-bg-subtle" onClick={() => { setPage(match.page); setZoom(1); setPan({ x: 0, y: 0 }); setRegions([]); }}><strong>Pág. {match.page}</strong> · {match.excerpt}</button>)}</div> : null}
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
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => { drag.current = null; }}
        >
          {pdf ? (pdfSheet ? <PdfPage key={page} sheet={pdfSheet} alt={`${diagram.name}, página ${page}`} zoom={zoom} pan={pan} regions={regions} dimensions={dimensions}/> : <p className="absolute left-3 top-3 rounded bg-bg-elevated p-3 text-sm text-fg">{pdfError || "Preparando página…"}</p>) : <FittedImage url={url} alt={diagram.name} zoom={zoom} pan={pan} regions={regions} dimensions={dimensions}/>}
        </div>
      )}
      {translationOpen ? <TranslationPanel url={url} name={diagram.name} mime={diagram.mime} page={page} onPage={(value) => { setPage(value); setRegions([]); }} onOverlay={(next, width, height) => { setRegions(next); setDimensions({ width, height }); }} onClose={() => setTranslationOpen(false)} /> : null}
    </section>
  );
}
