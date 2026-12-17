import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import { useLanguage } from './language';

GlobalWorkerOptions.workerSrc = worker;

export function openPdf(source: Uint8Array | string) {
  return getDocument({
    ...(typeof source === 'string' ? { url: source } : { data: source }),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
  });
}

export async function extractPages(pdf: PDFDocumentProxy, onProgress?: (page: number) => void, signal?: AbortSignal) {
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    signal?.throwIfAborted();
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    signal?.throwIfAborted();
    const text = content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ').trim();
    pages.push({ page: pageNumber, text });
    onProgress?.(pageNumber);
  }
  return pages;
}

export function PdfPage({ pdf, pageNumber, scale = 1, onSize, children }: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale?: number;
  onSize?: (size: { width: number; height: number }) => void;
  children?: React.ReactNode;
}) {
  const { isEnglish, translate } = useLanguage();
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('');
  const sizeListener = useRef(onSize);
  sizeListener.current = onSize;

  useEffect(() => {
    const output = canvas.current!;
    const textContainer = layer.current!;
    let active = true;
    let drawing: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    let textLayer: TextLayer | undefined;
    setStatus('正在加载页面');
    textContainer.replaceChildren();
    async function draw() {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      if (!active) return;
      const viewport = page.getViewport({ scale });
      const density = window.devicePixelRatio || 1;
      sizeListener.current?.({ width: viewport.width / scale, height: viewport.height / scale });
      output.width = Math.floor(viewport.width * density);
      output.height = Math.floor(viewport.height * density);
      output.style.width = `${viewport.width}px`;
      output.style.height = `${viewport.height}px`;
      textContainer.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
      drawing = page.render({
        canvas: output,
        viewport,
        transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0],
      });
      textLayer = new TextLayer({ textContentSource: content, container: textContainer, viewport });
      await Promise.all([drawing.promise, textLayer.render()]);
      if (!active) return;
      setStatus('');
    }
    void draw().catch(() => { if (active) setStatus('无法显示该页'); });
    return () => {
      active = false;
      drawing?.cancel();
      textLayer?.cancel();
    };
  }, [pdf, pageNumber, scale]);

  return (
    <div className="pdf-page" aria-label={isEnglish ? `Original page ${pageNumber}` : `原文第 ${pageNumber} 页`}>
      <canvas ref={canvas} />
      {children}
      <div className="textLayer" ref={layer} />
      {status && <p className="pdf-page-status" role="status">{translate(status)}</p>}
    </div>
  );
}
