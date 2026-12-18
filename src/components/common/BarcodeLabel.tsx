import React, { useEffect, useMemo, useState } from 'react';
import { Printer, ShieldAlert } from 'lucide-react';
import QRCode from 'qrcode';
import { encodeCode128B } from '../../lib/specimenLogic';

interface BarcodeLabelProps {
  barcodeValue: string;
  qrPayload?: string;
  orderNumber: string;
  patientName: string;
  patientId?: string;
  sampleType: string;
  containerName?: string;
  capColor?: string;
  volumeRequired?: string;
  destinationLabCode: string;
  repeatability: string;
  integrityToken?: string;
  onPrint?: () => void;
  compact?: boolean;
}

function extractHex(capColor?: string): string {
  const match = capColor?.match(/#[0-9A-Fa-f]{6}/);
  return match ? match[0] : '#475569';
}

/**
 * Genuine ISO/IEC 15417 Code 128B Barcode + Scannable QR Code thermal label.
 * Generates 100% offline in the browser with zero external requests.
 */
export function BarcodeLabel({
  barcodeValue,
  qrPayload,
  orderNumber,
  patientName,
  patientId,
  sampleType,
  containerName,
  capColor,
  volumeRequired,
  destinationLabCode,
  repeatability,
  integrityToken,
  onPrint,
  compact = false,
}: BarcodeLabelProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const encoded = useMemo(() => encodeCode128B(barcodeValue), [barcodeValue]);
  const qrValue = qrPayload || `ALP|${barcodeValue}|${orderNumber}|${patientId || ''}`;
  const isNonRepeatable = repeatability === 'NON_REPEATABLE';
  const swatchHex = extractHex(capColor);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrValue, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: compact ? 84 : 104,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrValue, compact]);

  const handlePrint = () => {
    if (onPrint) onPrint();
    window.print();
  };

  return (
    <div className="bg-white border border-slate-300 rounded-md p-3 flex flex-col gap-2 max-w-sm break-inside-avoid">
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-600 border-b border-slate-200 pb-1">
        <span className="font-bold text-slate-900">ALPHA LAB → {destinationLabCode}</span>
        <span className="font-bold text-slate-900">{orderNumber}</span>
      </div>

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-xs font-bold text-slate-900 truncate">{patientName}</div>
          {patientId && (
            <div className="text-[10px] font-mono text-[#0284C7]">{patientId}</div>
          )}
          <div className="flex items-center gap-1.5 text-[10px] text-slate-700 pt-0.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-slate-300"
              style={{ backgroundColor: swatchHex }}
              aria-hidden="true"
            />
            <span className="truncate font-medium">
              {containerName || sampleType}
              {volumeRequired ? ` · ${volumeRequired}` : ''}
            </span>
          </div>
          {isNonRepeatable && (
            <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#DC2626] pt-0.5">
              <ShieldAlert className="w-3 h-3 shrink-0" />
              <span>NON-REPEATABLE</span>
            </div>
          )}
        </div>

        {qrDataUrl && (
          <img
            src={qrDataUrl}
            alt={`QR ${barcodeValue}`}
            className={`${compact ? 'w-14 h-14' : 'w-16 h-16'} shrink-0 border border-slate-200 rounded bg-white`}
          />
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded px-2 py-1.5 flex flex-col items-center">
        <svg
          viewBox={`0 0 ${encoded.totalWidth} 38`}
          className="w-full h-10"
          preserveAspectRatio="none"
          role="img"
          aria-label={`Code 128B Barcode ${barcodeValue}`}
        >
          <rect x="0" y="0" width={encoded.totalWidth} height="38" fill="#FFFFFF" />
          {encoded.bars.map((bar, i) => (
            <rect
              key={i}
              x={bar.x}
              y="2"
              width={bar.width}
              height="34"
              fill="#0F172A"
            />
          ))}
        </svg>
        <div className="w-full flex items-center justify-between text-[10px] font-mono text-slate-800 pt-0.5 tabular-nums">
          <span className="font-bold tracking-wider">{barcodeValue}</span>
          {integrityToken && <span className="text-slate-400">#{integrityToken.slice(0, 6)}</span>}
        </div>
      </div>

      <button
        type="button"
        onClick={handlePrint}
        className="no-print inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-700 hover:text-slate-950 border border-slate-200 rounded py-1.5 px-2.5 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <Printer className="w-3.5 h-3.5" />
        <span>Print Code-128 + QR Label</span>
      </button>
    </div>
  );
}
