"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LocateFixed, Loader2, Minus, Navigation, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { createAppleMap, createStreetMap, loadAppleMaps, type LocationMapEvents, type LocationMapView } from "./location-map-view";
import "leaflet/dist/leaflet.css";

interface LocationMapProps {
  onLocationChange?: (lat: number, lng: number, source: "drag" | "geolocation" | "zoom" | "map") => void;
  onCurrentLocationResolved?: (lat: number, lng: number) => void;
  onCurrentLocationError?: (message: string) => void;
  onCurrentLocationLoadingChange?: (isLoading: boolean) => void;
  initialLat?: number;
  initialLng?: number;
  className?: string;
  squareControls?: boolean;
  readOnly?: boolean;
  autoLocate?: boolean;
}

export function LocationMap({ onLocationChange, onCurrentLocationResolved, onCurrentLocationError, onCurrentLocationLoadingChange, initialLat, initialLng, className = "w-full h-[300px] rounded-xl overflow-hidden relative", squareControls = false, readOnly = false, autoLocate = true }: LocationMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LocationMapView | null>(null);
  const positionRef = useRef({ lat: initialLat, lng: initialLng });
  const callbacks = useRef({ onLocationChange, onCurrentLocationResolved, onCurrentLocationError, onCurrentLocationLoadingChange });
  const [isMoving, setIsMoving] = useState(false);
  const [isZooming, setIsZooming] = useState(false);
  const zoomSettleTimerRef = useRef<number | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const ready = status === "ready";

  useEffect(() => {
    callbacks.current = { onLocationChange, onCurrentLocationResolved, onCurrentLocationError, onCurrentLocationLoadingChange };
  }, [onLocationChange, onCurrentLocationResolved, onCurrentLocationError, onCurrentLocationLoadingChange]);

  const locate = useCallback((showAlert: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    if (!navigator.geolocation) {
      callbacks.current.onCurrentLocationError?.("Trình duyệt này không hỗ trợ định vị.");
      return;
    }

    setIsLocating(true);
    callbacks.current.onCurrentLocationLoadingChange?.(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => {
        if (mapRef.current !== map) return;
        setIsLocating(false);
        callbacks.current.onCurrentLocationLoadingChange?.(false);
        callbacks.current.onCurrentLocationResolved?.(latitude, longitude);
        map.centerOn(latitude, longitude);
        callbacks.current.onLocationChange?.(latitude, longitude, "geolocation");
      },
      (error) => {
        if (mapRef.current !== map) return;
        setIsLocating(false);
        callbacks.current.onCurrentLocationLoadingChange?.(false);
        const message = error.code === error.PERMISSION_DENIED
          ? "Vui lòng cho phép trình duyệt truy cập vị trí hiện tại."
          : "Không thể lấy vị trí hiện tại. Vui lòng thử lại.";
        callbacks.current.onCurrentLocationError?.(message);
        if (showAlert && !callbacks.current.onCurrentLocationError) window.alert(message);
      },
    );
  }, []);

  useEffect(() => {
    positionRef.current = { lat: initialLat, lng: initialLng };
    const map = mapRef.current;
    if (!map || initialLat == null || initialLng == null || !Number.isFinite(initialLat) || !Number.isFinite(initialLng)) return;
    const current = map.getCenter();
    if (Math.abs(current.lat - initialLat) < 0.000001 && Math.abs(current.lng - initialLng) < 0.000001) return;
    map.centerOn(initialLat, initialLng);
  }, [initialLat, initialLng]);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    const authorization = new AbortController();
    let mounted = true;
    const events: LocationMapEvents = {
      move: (lat, lng, source) => callbacks.current.onLocationChange?.(lat, lng, source),
      moving: setIsMoving,
      zooming: (active) => {
        if (zoomSettleTimerRef.current !== null) {
          window.clearTimeout(zoomSettleTimerRef.current);
          zoomSettleTimerRef.current = null;
        }
        if (active) {
          setIsZooming(true);
        } else {
          zoomSettleTimerRef.current = window.setTimeout(() => {
            zoomSettleTimerRef.current = null;
            setIsZooming(false);
          }, 160);
        }
      },
    };

    async function initialize() {
      const kit = await loadAppleMaps();
      if (!mounted || !container) return;
      if (kit) {
        const { lat, lng } = positionRef.current;
        try {
          const appleMap = await createAppleMap(kit, container, { lat: lat ?? 10.762622, lng: lng ?? 106.660172 }, events, authorization.signal, !readOnly);
          if (!mounted) {
            appleMap?.destroy();
            return;
          }
          mapRef.current = appleMap;
          if (appleMap) container.dataset.mapProvider = "apple";
        } catch {
          if (!mounted) return;
          container.replaceChildren();
        }
      }
      if (!mapRef.current) {
        const L = (await import("leaflet")).default;
        if (!mounted) return;
        const { lat, lng } = positionRef.current;
        mapRef.current = createStreetMap(L, container, { lat: lat ?? 10.762622, lng: lng ?? 106.660172 }, events, !readOnly);
        container.dataset.mapProvider = "openstreetmap";
      }
      setStatus("ready");
      if (autoLocate && !readOnly && positionRef.current.lat == null && positionRef.current.lng == null) locate(false);
    }

    void initialize().catch(() => {
      if (mounted) setStatus("unavailable");
    });
    return () => {
      mounted = false;
      authorization.abort();
      if (zoomSettleTimerRef.current !== null) {
        window.clearTimeout(zoomSettleTimerRef.current);
        zoomSettleTimerRef.current = null;
      }
      const map = mapRef.current;
      mapRef.current = null;
      map?.destroy();
    };
  }, [autoLocate, locate, readOnly]);

  return (
    <div
      className={`${className} bg-[#eef2ef] [&_.leaflet-control-attribution]:!m-0 [&_.leaflet-control-attribution]:!bg-white/80 [&_.leaflet-control-attribution]:!px-1.5 [&_.leaflet-control-attribution]:!py-0.5 [&_.leaflet-control-attribution]:!text-[10px] [&_.leaflet-control-attribution]:!text-neutral-600`}
      onClick={(e) => e.stopPropagation()}
    >
      <div ref={mapContainerRef} className="h-full w-full bg-[#eef2ef]" style={{ zIndex: 0 }} />
      {!ready && (
        <p role="status" className="absolute inset-0 z-10 m-0 grid place-items-center bg-background/85 px-4 text-center text-xs text-muted-foreground">
          {status === "loading" ? "Đang tải bản đồ…" : "Không thể tải bản đồ. Vui lòng thử lại."}
        </p>
      )}

      {!readOnly && (
        <button
          type="button"
          onClick={() => locate(true)}
          disabled={!ready || isLocating}
          aria-label="Lấy vị trí hiện tại"
          className={`absolute top-2 left-3 z-20 flex h-10 items-center justify-center gap-2 border border-black/5 bg-white px-3.5 text-xs font-bold text-[#008f45] shadow-[0_4px_18px_rgba(0,0,0,0.12)] transition-all hover:bg-[#f2fff7] active:scale-[0.98] disabled:opacity-60 ${squareControls ? "rounded-none" : "rounded-full"}`}
        >
          {isLocating ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-5 w-5" />}
          <span>{isLocating ? "Đang lấy vị trí…" : "Lấy vị trí hiện tại"}</span>
        </button>
      )}

      <div
        hidden={!ready}
        className={cn(
          "pointer-events-none absolute top-1/2 left-1/2 z-20 origin-bottom -translate-x-1/2 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out",
          isMoving
            ? "-translate-y-[calc(100%+6px)] scale-105"
            : isZooming
              ? "-translate-y-[calc(100%+3px)] scale-[1.04]"
              : "-translate-y-full scale-100",
          readOnly ? "h-11 w-[30px]" : "h-16 w-11",
        )}
      >
        <svg
          viewBox="0 0 44 64"
          aria-hidden="true"
          className="absolute inset-0 h-full w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
        >
          <path
            d="M22 0C9.85 0 0 9.85 0 22C0 39.8 13 54.8 22 64C31 54.8 44 39.8 44 22C44 9.85 34.15 0 22 0Z"
            fill="white"
          />
          <path
            d="M22 4C12.059 4 4 12.059 4 22C4 36.4 14.5 49.7 22 57.8C29.5 49.7 40 36.4 40 22C40 12.059 31.941 4 22 4Z"
            fill="#00b14f"
          />
        </svg>
        <Navigation className="absolute top-[20%] left-[48%] z-10 h-auto w-[48%] -translate-x-1/2 -rotate-3 fill-white text-white" strokeWidth={1.9} />
      </div>

      <div
        hidden={!ready}
        className={cn(
          "pointer-events-none absolute left-1/2 top-1/2 z-10 h-1 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#174d31]/35 shadow-[0_1px_2px_rgba(0,80,40,0.32)] motion-safe:transition-all motion-safe:duration-200",
          isMoving ? "scale-50 opacity-25" : isZooming ? "scale-75 opacity-45" : "scale-100 opacity-80",
        )}
      />

      {!readOnly && (
        <div className={`absolute right-3 bottom-6 z-20 grid overflow-hidden border border-black/10 bg-white shadow-[0_4px_18px_rgba(0,0,0,0.12)] ${squareControls ? "rounded-none" : "rounded-[12px]"}`}>
          <button type="button" aria-label="Phóng to" disabled={!ready} onClick={() => mapRef.current?.zoomBy(1)} className="flex h-9 w-9 items-center justify-center text-neutral-700 hover:bg-neutral-50 active:bg-neutral-100 disabled:opacity-60"><Plus className="h-4 w-4" /></button>
          <span className="mx-2 border-t border-neutral-200" />
          <button type="button" aria-label="Thu nhỏ" disabled={!ready} onClick={() => mapRef.current?.zoomBy(-1)} className="flex h-9 w-9 items-center justify-center text-neutral-700 hover:bg-neutral-50 active:bg-neutral-100 disabled:opacity-60"><Minus className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}
