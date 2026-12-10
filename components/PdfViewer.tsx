"use client";

import { Minus, Plus } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  materialId: string;
  watermark: string;
};

const MIN_SCALE = 0.6;
const MAX_SCALE = 2.4;
const SCALE_STEP = 0.15;

export default function PdfViewer({ materialId, watermark }: Props) {
  const [scale, setScale] = useState(1.15);
  const [pages, setPages] = useState<number[]>([]);
  const [error, setError] = useState("");
  const canvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const renderTasksRef = useRef<Record<number, RenderTask>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const updateScale = useCallback((direction: 1 | -1) => {
    setScale((value) => {
      const next = value + direction * SCALE_STEP;
      return Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
    });
  }, []);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const handleNativeWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      updateScale(event.deltaY < 0 ? 1 : -1);
    };
    scroll.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => {
      scroll.removeEventListener("wheel", handleNativeWheel);
    };
  }, [updateScale]);

  useEffect(() => {
    let cancelled = false;
    const renderTasks = renderTasksRef.current;
    setPages([]);
    setError("");
    let loadingTask: PDFDocumentLoadingTask | undefined;
    async function load() {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const response = await fetch(`/api/student/materials/${materialId}`, { cache: "no-store" });
        if (!response.ok) throw new Error((await response.json()).error || "教材加载失败");
        const data = await response.arrayBuffer();
        if (cancelled) return;
        // Canvas-only rendering does not instantiate the PDF viewer scripting manager.
        loadingTask = pdfjs.getDocument({ data });
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        pdfRef.current = pdf;
        setPages(Array.from({ length: pdf.numPages }, (_, index) => index + 1));
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "教材加载失败");
      }
    }
    void load();
    return () => {
      cancelled = true;
      Object.values(renderTasks).forEach((task) => task.cancel());
      pdfRef.current = null;
      void loadingTask?.destroy().catch(() => undefined);
    };
  }, [materialId]);

  useEffect(() => {
    let cancelled = false;
    const renderTasks = renderTasksRef.current;
    async function render() {
      const pdf = pdfRef.current;
      if (!pdf || !pages.length) return;
      for (const pageNumber of pages) {
        const canvas = canvasRefs.current[pageNumber];
        if (!canvas || cancelled) continue;
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const context = canvas.getContext("2d");
        if (!context) continue;
        renderTasks[pageNumber]?.cancel();
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const task = page.render({ canvas, viewport });
        renderTasks[pageNumber] = task;
        try {
          await task.promise;
        } catch (err) {
          if (!cancelled && !(err instanceof Error && err.name === "RenderingCancelledException")) {
            throw err;
          }
        } finally {
          if (renderTasks[pageNumber] === task) {
            delete renderTasks[pageNumber];
          }
        }
      }
    }
    void render().catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : "教材渲染失败");
    });
    return () => {
      cancelled = true;
      Object.values(renderTasks).forEach((task) => task?.cancel());
    };
  }, [pages, scale]);

  return (
    <div className="viewer-panel">
      <div className="viewer-toolbar">
        <button className="secondary" onClick={() => updateScale(-1)} title="缩小">
          <Minus size={16} />
        </button>
        <span>{Math.round(scale * 100)}%</span>
        <button className="secondary" onClick={() => updateScale(1)} title="放大">
          <Plus size={16} />
        </button>
      </div>
      <div className="pdf-scroll" ref={scrollRef}>
        {error ? <p className="error">{error}</p> : null}
        {!error && !pages.length ? <p className="muted">正在加载教材...</p> : null}
        {pages.map((page) => (
          <canvas
            className="pdf-page"
            key={page}
            ref={(node) => {
              canvasRefs.current[page] = node;
            }}
          />
        ))}
      </div>
      <div className="watermark">
        <div className="watermark-text">
          {Array.from({ length: 18 }, (_, index) => (
            <span key={index}>{watermark}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
