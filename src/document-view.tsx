import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Annotation } from '../shared/papers';
import { PdfPage } from './pdf';
import { useLanguage } from './language';

type Size = { width: number; height: number };
type ViewProps = {
  pdf: PDFDocumentProxy; page: number; zoom: number; annotations: Annotation[];
};

export function OriginalPage({ pdf, page, zoom, annotations, onSize }: ViewProps & { onSize?: (size: Size) => void }) {
  return <PdfPage pdf={pdf} pageNumber={page} scale={zoom} onSize={onSize}>
    <div className="pdf-highlights" aria-hidden="true">{annotations.filter(item => item.page === page).flatMap(item => item.rects.map((rect, index) =>
      <span key={`${item.id}:${index}`} style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%` }} />))}</div>
  </PdfPage>;
}

export function ContinuousDocument({ pdf, page, zoom, annotations, jump, onPage }: ViewProps & {
  jump: { page: number } | undefined; onPage: (page: number) => void;
}) {
  const { t } = useLanguage();
  const viewport = useRef<HTMLDivElement>(null);
  const activePage = useRef(page);
  const [nearby, setNearby] = useState<Set<number>>(() => new Set([page]));
  const [sizes, setSizes] = useState<Record<number, Size>>({});
  const [baseSize, setBaseSize] = useState<Size>();
  const pageChanged = useRef(onPage);
  pageChanged.current = onPage;
  const frame = useRef(0);
  const children = useRef(new Map<number, HTMLElement>());
  const applied = useRef<{ zoom: number; jump: typeof jump } | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void pdf.getPage(1).then(first => {
      const size = first.getViewport({ scale: 1 });
      if (active) setBaseSize({ width: size.width, height: size.height });
    }).catch(() => { if (active) setBaseSize({ width: 595, height: 842 }); });
    return () => { active = false; };
  }, [pdf]);

  useLayoutEffect(() => {
    const area = viewport.current;
    const target = children.current.get(page);
    if (!area || !target) return;
    // The search parameters may commit separately from the jump request.
    const requestedJump = jump?.page === page ? jump : applied.current?.jump;
    if (applied.current?.zoom === zoom && applied.current.jump === requestedJump && activePage.current === page) return;
    activePage.current = page;
    applied.current = { zoom, jump: requestedJump };
    area.scrollTop = target.offsetTop;
  }, [page, jump, zoom, baseSize]);

  useEffect(() => {
    const area = viewport.current;
    if (!area || !baseSize) return;
    const observer = new IntersectionObserver(entries => setNearby(previous => {
      const next = new Set(previous);
      for (const entry of entries) {
        const number = Number((entry.target as HTMLElement).dataset.page);
        if (entry.isIntersecting) next.add(number);
        else next.delete(number);
      }
      return next;
    }), { root: area, rootMargin: '400px 0px' });
    for (const slot of children.current.values()) observer.observe(slot);
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current); };
  }, [baseSize]);

  function updatePage() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const area = viewport.current;
      if (!area) return;
      const line = area.scrollTop + Math.min(100, area.clientHeight / 4);
      let low = 1;
      let high = pdf.numPages;
      while (low < high) {
        const next = Math.ceil((low + high) / 2);
        const slot = children.current.get(next);
        if (!slot) return;
        if (slot.offsetTop <= line) low = next;
        else high = next - 1;
      }
      if (low !== activePage.current) {
        activePage.current = low;
        pageChanged.current(low);
      }
    });
  }

  const lastHeight = ((sizes[pdf.numPages] ?? baseSize)?.height ?? 842) * zoom;
  return <div ref={viewport} className="original-viewport continuous-pages" aria-label={t('上下滚动原文')} tabIndex={0} onScroll={updatePage}
    style={{ paddingBottom: `max(8px, calc(min(72vh, 850px) - ${lastHeight}px + 8px))` }}>
    {baseSize && Array.from({ length: pdf.numPages }, (_, index) => {
      const number = index + 1;
      const size = sizes[number] ?? baseSize;
      return <div key={number} data-page={number} className="document-slot"
        ref={element => { if (element) children.current.set(number, element); else children.current.delete(number); }}
        style={{ width: size.width * zoom, height: size.height * zoom }}>
        {(nearby.has(number) || number === page) && <OriginalPage pdf={pdf} page={number} zoom={zoom} annotations={annotations}
          onSize={size => setSizes(current => current[number]?.height === size.height && current[number]?.width === size.width ? current : { ...current, [number]: size })} />}
      </div>;
    })}
  </div>;
}
