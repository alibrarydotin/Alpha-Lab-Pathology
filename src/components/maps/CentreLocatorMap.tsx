import React, { useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import type { Branch } from '../../types/domain';
import { MapPin, Phone, Clock, ShieldCheck } from 'lucide-react';

interface CentreLocatorMapProps {
  branches: Branch[];
  selectedBranchId?: string;
  onSelectBranch: (branch: Branch) => void;
}

function BranchMarker({
  branch,
  isSelected,
  onSelect,
}: {
  branch: Branch;
  isSelected: boolean;
  onSelect: (b: Branch) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: branch.lat, lng: branch.lng }}
        onClick={() => onSelect(branch)}
        title={branch.name}
      >
        <Pin
          background={branch.isProcessingLab ? '#0284C7' : '#0F766E'}
          borderColor="#0F172A"
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.2 : 1.0}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={280}>
          <div className="p-1 text-xs text-slate-900 space-y-1">
            <div className="font-semibold">{branch.name}</div>
            <div className="text-slate-600">
              {branch.address}, {branch.city} - {branch.pincode}
            </div>
            <div className="font-mono text-[11px] text-slate-500">
              {branch.branchCode} · {branch.isProcessingLab ? 'Processing Lab' : 'Collection Centre'}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function CentreLocatorMap({
  branches,
  selectedBranchId,
  onSelectBranch,
}: CentreLocatorMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const activeBranches = branches.filter((b) => b.status === 'ACTIVE');
  const [internalSelected, setInternalSelected] = useState<string>(
    selectedBranchId || activeBranches[0]?.id || '',
  );
  const currentId = selectedBranchId || internalSelected;
  const selected = activeBranches.find((b) => b.id === currentId) || activeBranches[0];

  const handleSelect = (b: Branch) => {
    setInternalSelected(b.id);
    onSelectBranch(b);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <div className="lg:col-span-5 space-y-3 max-h-[460px] overflow-y-auto pr-1">
        {activeBranches.map((b) => {
          const active = b.id === selected?.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => handleSelect(b)}
              className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                active
                  ? 'bg-sky-50/70 border-[#0284C7]'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-sm text-slate-900">{b.name}</div>
                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                  {b.branchCode}
                </span>
              </div>
              <div className="text-xs text-slate-600 mt-1 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  {b.address}, {b.city}, {b.stateCode} - {b.pincode}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 mt-2">
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3 h-3" />
                  {b.phone}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {b.timings}
                </span>
              </div>
              <div className="mt-2 text-[11px] font-medium">
                {b.isProcessingLab ? (
                  b.isNablAccredited ? (
                    <span className="inline-flex items-center gap-1 text-[#0F766E]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Processing Lab · NABL Cert {b.nablCertNo} (Test-Specific Scope)
                    </span>
                  ) : (
                    <span className="text-slate-600">Processing Lab · Non-NABL Scope</span>
                  )
                ) : (
                  <span className="text-slate-600">
                    Sample Collection / Franchise Centre (Tests routed to processing labs)
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="lg:col-span-7 border border-slate-200 rounded-lg overflow-hidden bg-slate-100 h-[460px]">
        {apiKey ? (
          <APIProvider apiKey={apiKey} libraries={['marker']} language="en" region="IN">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={
                selected ? { lat: selected.lat, lng: selected.lng } : { lat: 22.5937, lng: 78.9629 }
              }
              center={selected ? { lat: selected.lat, lng: selected.lng } : undefined}
              defaultZoom={5}
              zoom={selected ? 12 : 5}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              {activeBranches.map((b) => (
                <BranchMarker
                  key={b.id}
                  branch={b}
                  isSelected={b.id === selected?.id}
                  onSelect={handleSelect}
                />
              ))}
            </GoogleMap>
          </APIProvider>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-50">
            <MapPin className="w-8 h-8 text-[#0284C7] mb-2" />
            <div className="text-sm font-semibold text-slate-900">
              Interactive Centre Map Ready
            </div>
            <p className="text-xs text-slate-600 max-w-md mt-1">
              Selected Centre: {selected?.name} ({selected?.lat.toFixed(4)}, {selected?.lng.toFixed(4)}).
              Configure VITE_GOOGLE_MAPS_API_KEY in environment secrets to render live Google Maps tiles.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
