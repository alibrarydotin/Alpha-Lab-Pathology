import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Columns2,
  Grid3x3,
  Link2,
  MapPin,
  MousePointer2,
  RotateCcw,
  Square,
  Circle,
  ZoomIn,
  ZoomOut,
  ShieldCheck,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import { isSafeExternalTileUrl } from '../../lib/lisLogic';

export interface WsiImageMeta {
  id: number;
  caseId: number;
  imageKind: string;
  slideLabel: string;
  stain: string;
  magnification: string;
  scannerVendor?: string | null;
  tileFormat: string;
  externalTileManifestUrl?: string | null;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  caption?: string | null;
  uploadedByName: string;
  createdAt: string;
}

export interface WsiAnnotation {
  id: number;
  imageId: number;
  shape: 'PIN' | 'RECT' | 'CIRCLE' | string;
  xNorm: number;
  yNorm: number;
  widthNorm: number;
  heightNorm: number;
  zoomLevel: number;
  label: string;
  note: string;
  color: string;
  createdByName: string;
  createdByRole: string;
  createdAt: string;
}

interface ViewportState {
  zoom: number;
  panX: number;
  panY: number;
}

interface SlidePaneProps {
  image: WsiImageMeta | null;
  blobUrl: string | null;
  annotations: WsiAnnotation[];
  viewport: ViewportState;
  onViewportChange: (next: ViewportState) => void;
  showTileGrid: boolean;
  brightness: number;
  contrast: number;
  toolMode: 'PAN' | 'PIN' | 'RECT' | 'CIRCLE';
  onCreateAnnotation?: (payload: {
    imageId: number;
    shape: 'PIN' | 'RECT' | 'CIRCLE';
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
    zoomLevel: number;
  }) => void;
  labelPrefix?: string;
}

function SlideCanvasPane({
  image,
  blobUrl,
  annotations,
  viewport,
  onViewportChange,
  showTileGrid,
  brightness,
  contrast,
  toolMode,
  onCreateAnnotation,
  labelPrefix,
}: SlidePaneProps) {
  const dragRef = useRef<{ startX: number; startY: number; origPanX: number; origPanY: number } | null>(null);
  const drawStartRef = useRef<{ xNorm: number; yNorm: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const getNormCoords = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { xNorm: 0.5, yNorm: 0.5 };
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const imgX = (clientX - rect.left - cx - viewport.panX) / viewport.zoom + cx;
    const imgY = (clientY - rect.top - cy - viewport.panY) / viewport.zoom + cy;
    return {
      xNorm: Math.max(0, Math.min(1, imgX / rect.width)),
      yNorm: Math.max(0, Math.min(1, imgY / rect.height)),
    };
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 0.85;
    const nextZoom = Math.max(0.5, Math.min(16, Number((viewport.zoom * factor).toFixed(2))));
    onViewportChange({ ...viewport, zoom: nextZoom });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!image) return;
    if (toolMode === 'PAN') {
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origPanX: viewport.panX,
        origPanY: viewport.panY,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    if (toolMode === 'PIN' && onCreateAnnotation) {
      const pt = getNormCoords(e.clientX, e.clientY);
      onCreateAnnotation({
        imageId: image.id,
        shape: 'PIN',
        xNorm: pt.xNorm,
        yNorm: pt.yNorm,
        widthNorm: 0.04,
        heightNorm: 0.04,
        zoomLevel: viewport.zoom,
      });
      return;
    }
    if ((toolMode === 'RECT' || toolMode === 'CIRCLE') && onCreateAnnotation) {
      drawStartRef.current = getNormCoords(e.clientX, e.clientY);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    onViewportChange({
      ...viewport,
      panX: dragRef.current.origPanX + dx,
      panY: dragRef.current.origPanY + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    dragRef.current = null;
    if (drawStartRef.current && image && onCreateAnnotation && (toolMode === 'RECT' || toolMode === 'CIRCLE')) {
      const end = getNormCoords(e.clientX, e.clientY);
      const start = drawStartRef.current;
      drawStartRef.current = null;
      const xNorm = Math.min(start.xNorm, end.xNorm);
      const yNorm = Math.min(start.yNorm, end.yNorm);
      const widthNorm = Math.max(0.04, Math.abs(end.xNorm - start.xNorm));
      const heightNorm = Math.max(0.04, Math.abs(end.yNorm - start.yNorm));
      onCreateAnnotation({
        imageId: image.id,
        shape: toolMode,
        xNorm,
        yNorm,
        widthNorm,
        heightNorm,
        zoomLevel: viewport.zoom,
      });
    }
  };

  const tileLevel = viewport.zoom >= 8 ? 16 : viewport.zoom >= 4 ? 8 : viewport.zoom >= 2 ? 4 : 2;
  const tileCols = Array.from({ length: tileLevel }, (_, i) => i);

  return (
    <div className="relative bg-slate-950 rounded-lg border border-slate-700 overflow-hidden h-[360px] sm:h-[420px] select-none">
      <div className="absolute top-2 left-2 z-20 flex flex-wrap items-center gap-1.5 pointer-events-none">
        {labelPrefix && (
          <span className="px-2 py-0.5 rounded bg-slate-900/85 text-white text-[10px] font-bold">
            {labelPrefix}
          </span>
        )}
        {image && (
          <span className="px-2 py-0.5 rounded bg-slate-900/85 text-slate-100 text-[10px] font-mono">
            {image.slideLabel} · {image.stain} · {image.magnification} · {image.tileFormat}
          </span>
        )}
      </div>

      <div className="absolute bottom-2 right-2 z-20 px-2 py-0.5 rounded bg-slate-900/85 text-white text-[10px] font-mono pointer-events-none">
        Zoom {viewport.zoom.toFixed(1)}x · Level {tileLevel}x{tileLevel} tiles
      </div>

      <div className="absolute bottom-2 left-2 z-20 flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-900/85 text-white text-[10px] font-mono pointer-events-none">
        <span className="inline-block h-0.5 bg-white" style={{ width: `${Math.max(18, Math.min(72, Math.round(28 * viewport.zoom)))}px` }} />
        <span>{Math.round(100 / viewport.zoom)} µm</span>
      </div>

      <div
        ref={containerRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`w-full h-full flex items-center justify-center ${toolMode === 'PAN' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
      >
        {!image ? (
          <div className="text-xs text-slate-400">Select or upload a microscopy / WSI slide image.</div>
        ) : !blobUrl ? (
          <div className="text-xs text-slate-300">Loading authenticated slide image…</div>
        ) : (
          <div
            className="relative w-full h-full flex items-center justify-center"
            style={{
              transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
              transformOrigin: 'center center',
            }}
          >
            <img
              src={blobUrl}
              alt={image.slideLabel}
              draggable={false}
              className="w-full h-full object-contain pointer-events-none"
              style={{ filter: `brightness(${brightness}%) contrast(${contrast}%)` }}
            />

            {/* Virtual Pyramid Tile Grid Overlay for WSI Scanner Compatibility */}
            {showTileGrid && (
              <div className="absolute inset-0 pointer-events-none">
                {tileCols.map((r) =>
                  tileCols.map((c) => (
                    <div
                      key={`${r}-${c}`}
                      className="absolute border border-sky-400/35 text-[8px] font-mono text-sky-200/75 p-0.5"
                      style={{
                        left: `${(c / tileLevel) * 100}%`,
                        top: `${(r / tileLevel) * 100}%`,
                        width: `${100 / tileLevel}%`,
                        height: `${100 / tileLevel}%`,
                      }}
                    >
                      z{tileLevel}:{c},{r}
                    </div>
                  )),
                )}
              </div>
            )}

            {/* Saved Annotations Overlay */}
            <div className="absolute inset-0 pointer-events-none">
              {annotations.map((ann) => {
                if (ann.shape === 'PIN') {
                  return (
                    <div
                      key={ann.id}
                      className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                      style={{ left: `${ann.xNorm * 100}%`, top: `${ann.yNorm * 100}%` }}
                    >
                      <span
                        className="w-3 h-3 rounded-full border-2 border-white shadow"
                        style={{ backgroundColor: ann.color }}
                      />
                      <span
                        className="mt-0.5 px-1 py-0.2 rounded text-[8px] font-semibold text-white whitespace-nowrap shadow"
                        style={{ backgroundColor: ann.color }}
                      >
                        {ann.label}
                      </span>
                    </div>
                  );
                }
                return (
                  <div
                    key={ann.id}
                    className={`absolute border-2 ${ann.shape === 'CIRCLE' ? 'rounded-full' : 'rounded-sm'}`}
                    style={{
                      left: `${ann.xNorm * 100}%`,
                      top: `${ann.yNorm * 100}%`,
                      width: `${ann.widthNorm * 100}%`,
                      height: `${ann.heightNorm * 100}%`,
                      borderColor: ann.color,
                      backgroundColor: `${ann.color}18`,
                    }}
                  >
                    <span
                      className="absolute -top-4 left-0 px-1 rounded text-[8px] font-semibold text-white whitespace-nowrap"
                      style={{ backgroundColor: ann.color }}
                    >
                      {ann.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface WsiViewerProps {
  images: WsiImageMeta[];
  annotations: WsiAnnotation[];
  onSaveAnnotation: (payload: {
    imageId: number;
    shape: 'PIN' | 'RECT' | 'CIRCLE';
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
    zoomLevel: number;
    label: string;
    note: string;
    color: '#DC2626' | '#0284C7' | '#0F766E' | '#D97706' | '#7C3AED';
  }) => Promise<void>;
  canAnnotate: boolean;
}

export function WsiViewer({ images, annotations, onSaveAnnotation, canAnnotate }: WsiViewerProps) {
  const [primaryId, setPrimaryId] = useState<number | null>(images[0]?.id ?? null);
  const [compareMode, setCompareMode] = useState(false);
  const [secondaryId, setSecondaryId] = useState<number | null>(images[1]?.id ?? images[0]?.id ?? null);
  const [syncPanZoom, setSyncPanZoom] = useState(true);
  const [showTileGrid, setShowTileGrid] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [toolMode, setToolMode] = useState<'PAN' | 'PIN' | 'RECT' | 'CIRCLE'>('PAN');
  const [annColor, setAnnColor] = useState<'#DC2626' | '#0284C7' | '#0F766E' | '#D97706' | '#7C3AED'>('#DC2626');
  const [annLabel, setAnnLabel] = useState('ROI Finding');
  const [annNote, setAnnNote] = useState('');
  const [pendingShape, setPendingShape] = useState<{
    imageId: number;
    shape: 'PIN' | 'RECT' | 'CIRCLE';
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
    zoomLevel: number;
  } | null>(null);

  const [primaryVp, setPrimaryVp] = useState<ViewportState>({ zoom: 1, panX: 0, panY: 0 });
  const [secondaryVp, setSecondaryVp] = useState<ViewportState>({ zoom: 1, panX: 0, panY: 0 });
  const [blobCache, setBlobCache] = useState<Record<number, string>>({});
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    if (images.length > 0 && (!primaryId || !images.some((i) => i.id === primaryId))) {
      setPrimaryId(images[0].id);
    }
    if (images.length > 1 && (!secondaryId || !images.some((i) => i.id === secondaryId))) {
      setSecondaryId(images[1].id);
    }
  }, [images, primaryId, secondaryId]);

  const loadBlob = useCallback(async (imgId: number) => {
    if (blobCache[imgId]) return;
    try {
      const resp = await authFetch(`/api/lis/images/${imgId}/file`, { method: 'GET' });
      if (!resp.ok) return;
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      urlsRef.current.push(objUrl);
      setBlobCache((prev) => ({ ...prev, [imgId]: objUrl }));
    } catch {
      // Ignore aborted preview fetch
    }
  }, [blobCache]);

  useEffect(() => {
    if (primaryId) void loadBlob(primaryId);
    if (compareMode && secondaryId) void loadBlob(secondaryId);
  }, [primaryId, secondaryId, compareMode, loadBlob]);

  useEffect(() => {
    return () => {
      for (const u of urlsRef.current) URL.revokeObjectURL(u);
    };
  }, []);

  const primaryImg = images.find((i) => i.id === primaryId) ?? null;
  const secondaryImg = images.find((i) => i.id === secondaryId) ?? null;

  const handlePrimaryVp = (next: ViewportState) => {
    setPrimaryVp(next);
    if (syncPanZoom) setSecondaryVp(next);
  };
  const handleSecondaryVp = (next: ViewportState) => {
    setSecondaryVp(next);
    if (syncPanZoom) setPrimaryVp(next);
  };

  const resetView = () => {
    const reset = { zoom: 1, panX: 0, panY: 0 };
    setPrimaryVp(reset);
    setSecondaryVp(reset);
  };

  const handleCommitAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingShape) return;
    await onSaveAnnotation({
      ...pendingShape,
      label: annLabel.trim() || 'ROI',
      note: annNote.trim(),
      color: annColor,
    });
    setPendingShape(null);
    setAnnNote('');
    setToolMode('PAN');
  };

  if (images.length === 0) {
    return (
      <div className="border border-dashed border-slate-300 rounded-lg p-6 text-center text-xs text-slate-500">
        No microscopy or Whole Slide Imaging (WSI) slides uploaded for this case yet. Upload a PNG/JPEG/WEBP slide above to launch the tiled pan/zoom viewer, annotations, and side-by-side comparison.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={primaryId ?? ''}
            onChange={(e) => setPrimaryId(Number(e.target.value))}
            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
            aria-label="Primary slide"
          >
            {images.map((img) => (
              <option key={img.id} value={img.id}>
                Slide A: {img.slideLabel} ({img.stain}, {img.magnification})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => handlePrimaryVp({ ...primaryVp, zoom: Math.min(16, Number((primaryVp.zoom * 1.35).toFixed(2))) })}
            className="p-1.5 border border-slate-200 rounded bg-white hover:bg-slate-100 cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5 text-slate-700" />
          </button>
          <button
            type="button"
            onClick={() => handlePrimaryVp({ ...primaryVp, zoom: Math.max(0.5, Number((primaryVp.zoom / 1.35).toFixed(2))) })}
            className="p-1.5 border border-slate-200 rounded bg-white hover:bg-slate-100 cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5 text-slate-700" />
          </button>
          <button
            type="button"
            onClick={resetView}
            className="p-1.5 border border-slate-200 rounded bg-white hover:bg-slate-100 cursor-pointer"
            title="Reset zoom & pan"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-700" />
          </button>
          <button
            type="button"
            onClick={() => setShowTileGrid((p) => !p)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border rounded cursor-pointer ${
              showTileGrid ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            <Grid3x3 className="w-3.5 h-3.5" />
            Tiles
          </button>
          <button
            type="button"
            onClick={() => setCompareMode((p) => !p)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border rounded cursor-pointer ${
              compareMode ? 'bg-[#0284C7] text-white border-[#0284C7]' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            Compare
          </button>
          {compareMode && (
            <>
              <select
                value={secondaryId ?? ''}
                onChange={(e) => setSecondaryId(Number(e.target.value))}
                className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                aria-label="Comparison slide"
              >
                {images.map((img) => (
                  <option key={img.id} value={img.id}>
                    Slide B: {img.slideLabel} ({img.stain})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setSyncPanZoom((p) => !p)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border rounded cursor-pointer ${
                  syncPanZoom ? 'bg-[#0F766E] text-white border-[#0F766E]' : 'bg-white text-slate-700 border-slate-200'
                }`}
                title="Sync zoom & pan across comparison panes"
              >
                <Link2 className="w-3 h-3" />
                Sync
              </button>
            </>
          )}
        </div>

        {/* Annotation Mode Buttons */}
        {canAnnotate && (
          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'PAN', label: 'Pan', Icon: MousePointer2 },
              { id: 'PIN', label: 'Pin', Icon: MapPin },
              { id: 'RECT', label: 'Rect', Icon: Square },
              { id: 'CIRCLE', label: 'Circle', Icon: Circle },
            ] as const).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setToolMode(id)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border rounded cursor-pointer ${
                  toolMode === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                <Icon className="w-3 h-3" />
                {label}
              </button>
            ))}
            <select
              value={annColor}
              onChange={(e) => setAnnColor(e.target.value as typeof annColor)}
              className="px-1.5 py-1 text-[11px] border border-slate-200 rounded bg-white"
              aria-label="Annotation color"
            >
              <option value="#DC2626">Red</option>
              <option value="#0284C7">Blue</option>
              <option value="#0F766E">Teal</option>
              <option value="#D97706">Amber</option>
              <option value="#7C3AED">Violet</option>
            </select>
          </div>
        )}
      </div>

      {/* Brightness / Contrast Controls */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 px-1">
        <label className="flex items-center gap-2">
          <span>Brightness ({brightness}%)</span>
          <input type="range" min={50} max={180} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="w-24" />
        </label>
        <label className="flex items-center gap-2">
          <span>Contrast ({contrast}%)</span>
          <input type="range" min={50} max={200} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} className="w-24" />
        </label>
        <span className="inline-flex items-center gap-1 text-[#0F766E] font-medium ml-auto">
          <ShieldCheck className="w-3.5 h-3.5" />
          Private authenticated stream · Human-reviewed only
        </span>
      </div>

      {/* Save Annotation Dialog */}
      {pendingShape && (
        <form onSubmit={handleCommitAnnotation} className="bg-sky-50 border border-sky-200 rounded-lg p-3 flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[160px]">
            <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
              Annotation Label ({pendingShape.shape})
            </label>
            <input
              type="text"
              value={annLabel}
              onChange={(e) => setAnnLabel(e.target.value)}
              className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
              required
            />
          </div>
          <div className="flex-[2] min-w-[200px]">
            <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
              Microscopic Observation Note
            </label>
            <input
              type="text"
              value={annNote}
              onChange={(e) => setAnnNote(e.target.value)}
              placeholder="e.g., Atypical mitotic figure / target cells"
              className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
            />
          </div>
          <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded cursor-pointer">
            Save Marker
          </button>
          <button type="button" onClick={() => setPendingShape(null)} className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded cursor-pointer">
            Cancel
          </button>
        </form>
      )}

      {/* Viewport Grid */}
      <div className={`grid gap-3 ${compareMode ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        <SlideCanvasPane
          image={primaryImg}
          blobUrl={primaryImg ? blobCache[primaryImg.id] ?? null : null}
          annotations={primaryImg ? annotations.filter((a) => a.imageId === primaryImg.id) : []}
          viewport={primaryVp}
          onViewportChange={handlePrimaryVp}
          showTileGrid={showTileGrid}
          brightness={brightness}
          contrast={contrast}
          toolMode={toolMode}
          onCreateAnnotation={canAnnotate ? setPendingShape : undefined}
          labelPrefix="SLIDE A"
        />
        {compareMode && (
          <SlideCanvasPane
            image={secondaryImg}
            blobUrl={secondaryImg ? blobCache[secondaryImg.id] ?? null : null}
            annotations={secondaryImg ? annotations.filter((a) => a.imageId === secondaryImg.id) : []}
            viewport={secondaryVp}
            onViewportChange={handleSecondaryVp}
            showTileGrid={showTileGrid}
            brightness={brightness}
            contrast={contrast}
            toolMode={toolMode}
            onCreateAnnotation={canAnnotate ? setPendingShape : undefined}
            labelPrefix="SLIDE B"
          />
        )}
      </div>

      {/* External Compatible Scanner Manifest Note */}
      {primaryImg?.externalTileManifestUrl && isSafeExternalTileUrl(primaryImg.externalTileManifestUrl) && (
        <div className="text-[11px] bg-slate-50 border border-slate-200 rounded px-3 py-1.5 flex items-center justify-between gap-2">
          <span>
            <strong>External Scanner Descriptor ({primaryImg.tileFormat}):</strong>{' '}
            <span className="font-mono text-slate-600">{primaryImg.externalTileManifestUrl}</span>
          </span>
          <a
            href={primaryImg.externalTileManifestUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#0284C7] font-semibold underline shrink-0"
          >
            Open Manifest
          </a>
        </div>
      )}

      {/* Annotation Log */}
      {annotations.length > 0 && (
        <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-1.5">
          <div className="text-[11px] font-bold text-slate-700">Saved Slide Annotations ({annotations.length})</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
            {annotations.map((ann) => (
              <div key={ann.id} className="text-[11px] border border-slate-100 rounded px-2 py-1 flex items-start gap-2 bg-slate-50">
                <span className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{ backgroundColor: ann.color }} />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">
                    {ann.label} <span className="font-mono text-[10px] text-slate-400">({ann.shape} @ {ann.zoomLevel.toFixed(1)}x)</span>
                  </div>
                  {ann.note && <div className="text-slate-600">{ann.note}</div>}
                  <div className="text-[10px] text-slate-400">{ann.createdByName} · {ann.createdByRole}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
