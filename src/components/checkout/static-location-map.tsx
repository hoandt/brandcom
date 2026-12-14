"use client";

import dynamic from "next/dynamic";
import { Navigation } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const FallbackLocationMap = dynamic(
  () => import("./location-map").then((mod) => mod.LocationMap),
  { ssr: false },
);

function localeToMapLang(locale: string): string {
  const normalized = locale.trim().toLowerCase();
  if (normalized.startsWith("vi")) return "vi-VN";
  if (normalized.startsWith("th")) return "th-TH";
  return "en-US";
}

function buildStaticMapSrc(lat: number, lng: number, locale: string, width: number, height: number, zoom: number): string {
  const roundedLat = Math.round(lat * 100_000) / 100_000;
  const roundedLng = Math.round(lng * 100_000) / 100_000;
  const params = new URLSearchParams({
    lat: String(roundedLat),
    lng: String(roundedLng),
    w: String(width),
    h: String(height),
    z: String(zoom),
    lang: localeToMapLang(locale),
  });
  return `/api/locations/static-map?${params.toString()}`;
}

interface StaticLocationMapProps {
  lat: number;
  lng: number;
  locale: string;
  alt: string;
  width?: number;
  height?: number;
  zoom?: number;
  className?: string;
}

export function StaticLocationMap({
  lat,
  lng,
  locale,
  alt,
  width = 640,
  height = 160,
  zoom = 16,
  className = "relative h-32 w-full overflow-hidden sm:h-36",
}: StaticLocationMapProps) {
  const src = buildStaticMapSrc(lat, lng, locale, width, height, zoom);
  const imgRef = useRef<HTMLImageElement>(null);
  const [loadState, setLoadState] = useState<{ src: string; status: "loading" | "ready" | "error" }>({
    src,
    status: "loading",
  });
  const status = loadState.src === src ? loadState.status : "loading";

  useEffect(() => {
    const img = imgRef.current;
    if (!img || !img.complete) return;
    setLoadState({ src, status: img.naturalWidth > 0 ? "ready" : "error" });
  }, [src]);

  if (status === "error") {
    return (
      <FallbackLocationMap
        initialLat={lat}
        initialLng={lng}
        readOnly
        autoLocate={false}
        className={className}
      />
    );
  }

  return (
    <div className={cn("bg-muted/60", className)}>
      {status === "loading" && (
        <Skeleton aria-hidden="true" className="absolute inset-0 z-10 rounded-none" />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        width={width}
        height={height}
        decoding="async"
        onLoad={() => setLoadState({ src, status: "ready" })}
        onError={() => setLoadState({ src, status: "error" })}
        className={cn(
          "h-full w-full object-cover transition-opacity duration-150",
          status === "ready" ? "opacity-100" : "opacity-0",
        )}
      />

      <div
        hidden={status !== "ready"}
        className="pointer-events-none absolute top-1/2 left-1/2 z-20 h-11 w-[30px] -translate-x-1/2 -translate-y-full"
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
        <Navigation
          className="absolute top-[20%] left-[48%] z-10 h-auto w-[48%] -translate-x-1/2 -rotate-3 fill-white text-white"
          strokeWidth={1.9}
        />
      </div>

      <div
        hidden={status !== "ready"}
        className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-1 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#174d31]/35 opacity-80 shadow-[0_1px_2px_rgba(0,80,40,0.32)]"
      />
    </div>
  );
}
