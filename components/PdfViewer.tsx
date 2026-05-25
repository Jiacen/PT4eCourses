"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = {
  materialId: string;
  watermark: string;
};

export default function PdfViewer({ materialId, watermark }: Props) {
  const [scale, setScale] = useState(1.15);
  const [pages, setPages] = useState<number[]>([]);
  const [error, setError] = useState("");
  const canvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const pdfRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    setPages([]);
    setError("");
    async function load() {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const response = await fetch(`/api/student/materials/${materialId}`, { cache: "no-store" });
        if (!response.ok) throw new Error((await response.json()).error || "教材加载失败");
        const data = await response.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data }).promise;
        if (cancelled) return;
        pdfRef.current = pdf;
        setPages(Array.from({ length: pdf.numPages }, (_, index) => index + 1));
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "教材加载失败");
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [materialId]);

  useEffect(() => {
    let cancelled = false;
    async function render() {
      if (!pdfRef.current || !pages.length) return;
      for (const pageNumber of pages) {
        const canvas = canvasRefs.current[pageNumber];
        if (!canvas || cancelled) continue;
        const page = await pdfRef.current.getPage(pageNumber);
        const viewport = page.getViewport({ scale });
        const context = canvas.getContext("2d");
        if (!context) continue;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: context, viewport }).promise;
      }
    }
    render();
    return () => {
      cancelled = true;
    };
  }, [pages, scale]);

  return (
    <div className="viewer-panel">
      <div className="viewer-toolbar">
        <button className="secondary" onClick={() => setScale((value) => Math.max(0.6, value - 0.15))} title="缩小">
          <Minus size={16} />
        </button>
        <span>{Math.round(scale * 100)}%</span>
        <button className="secondary" onClick={() => setScale((value) => Math.min(2.4, value + 0.15))} title="放大">
          <Plus size={16} />
        </button>
      </div>
      <div className="pdf-scroll">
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
