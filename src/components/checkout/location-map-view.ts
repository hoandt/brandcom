type Coordinates = { lat: number; lng: number };
type MapInteraction = "drag" | "map";

export type LocationMapView = {
  getCenter: () => Coordinates;
  centerOn: (lat: number, lng: number) => void;
  zoomBy: (delta: number) => void;
  destroy: () => void;
};

export type LocationMapEvents = {
  move: (lat: number, lng: number, source: MapInteraction) => void;
  moving: (active: boolean) => void;
  zooming?: (active: boolean) => void;
};

type AppleCoordinate = { latitude: number; longitude: number };
type AppleSpan = { latitudeDelta: number; longitudeDelta: number };
type AppleRegion = { center: AppleCoordinate; span: AppleSpan };

interface AppleMap {
  center: AppleCoordinate;
  cameraDistance: number;
  setCenterAnimated?: (coordinate: AppleCoordinate, animated: boolean) => void;
  setRegionAnimated: (region: AppleRegion, animated: boolean) => void;
  setCameraDistanceAnimated: (distance: number, animated: boolean) => void;
  addEventListener: (type: string, callback: () => void) => void;
  destroy: () => void;
}

interface MapKit extends EventTarget {
  init: (options: {
    libraries: string[];
    language: string;
    authorizationCallback: (send: (token: string) => void) => void;
  }) => void;
  loadedLibraries?: string[];
  Map: new (container: HTMLDivElement, options: {
    region: AppleRegion;
    showsMapTypeControl: boolean;
    showsUserLocationControl: boolean;
    showsZoomControl: boolean;
    isRotationEnabled: boolean;
    isScrollEnabled: boolean;
    isZoomEnabled: boolean;
  }) => AppleMap;
  Coordinate: new (latitude: number, longitude: number) => AppleCoordinate;
  CoordinateSpan: new (latitudeDelta: number, longitudeDelta: number) => AppleSpan;
  CoordinateRegion: new (center: AppleCoordinate, span: AppleSpan) => AppleRegion;
}

let appleMaps: Promise<MapKit | null> | undefined;
const authorizedMapKits = new WeakSet<MapKit>();

async function fetchMapKitToken() {
  try {
    const response = await fetch("/api/locations/mapkit-token", {
      method: "POST",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const { token } = await response.json();
    return typeof token === "string" ? token : null;
  } catch {
    return null;
  }
}

export function loadAppleMaps() {
  return appleMaps ??= (async () => {
    let token = await fetchMapKitToken();
    if (!token) return null;

    return new Promise<MapKit | null>((resolve) => {
      const script = document.createElement("script");
      const browser = window as Window & { mapkit?: MapKit };
      let kit: MapKit | undefined;

      function finish(result: MapKit | null) {
        window.clearTimeout(timeout);
        kit?.removeEventListener("load", onReady);
        kit?.removeEventListener("error", onError);
        kit?.removeEventListener("load-error", onError);
        script.onload = null;
        script.onerror = null;
        if (!result) script.remove();
        resolve(result);
      }

      function onReady() {
        if (kit?.loadedLibraries?.includes("map")) finish(kit);
      }

      function onError() {
        finish(null);
      }

      const timeout = window.setTimeout(onError, 7000);
      script.src = "https://cdn.apple-mapkit.com/mk/6/mapkit.core.js";
      script.crossOrigin = "anonymous";
      script.async = true;
      script.onerror = onError;
      script.onload = () => {
        const namespace = browser.mapkit;
        if (!namespace) return onError();
        kit = namespace;

        kit.addEventListener("configuration-change", () => authorizedMapKits.add(namespace));
        kit.addEventListener("load", onReady);
        kit.addEventListener("error", onError);
        kit.addEventListener("load-error", onError);
        try {
          kit.init({
            libraries: ["map"],
            language: document.documentElement.lang || "vi",
            authorizationCallback: (send) => {
              if (token) {
                send(token);
                token = null;
              } else {
                void fetchMapKitToken().then((fresh) => send(fresh ?? ""));
              }
            },
          });
        } catch {
          onError();
        }
      };
      document.head.append(script);
    });
  })();
}

export async function createAppleMap(
  kit: MapKit,
  container: HTMLDivElement,
  point: Coordinates,
  events: LocationMapEvents,
  signal: AbortSignal,
  interactive: boolean,
): Promise<LocationMapView | null> {
  const regionAt = (lat: number, lng: number) => new kit.CoordinateRegion(
    new kit.Coordinate(lat, lng),
    new kit.CoordinateSpan(0.012, 0.012),
  );
  const map = new kit.Map(container, {
    region: regionAt(point.lat, point.lng),
    showsMapTypeControl: false,
    showsUserLocationControl: false,
    showsZoomControl: false,
    isRotationEnabled: false,
    isScrollEnabled: interactive,
    isZoomEnabled: interactive,
  });
  // MapKit loads the library before it authorizes the first map view.
  const authorized = authorizedMapKits.has(kit) || await new Promise<boolean>((resolve) => {
    function finish(success: boolean) {
      window.clearTimeout(timeout);
      kit.removeEventListener("configuration-change", onAuthorized);
      kit.removeEventListener("error", onError);
      signal.removeEventListener("abort", onError);
      resolve(success);
    }

    function onAuthorized() {
      finish(true);
    }

    function onError() {
      finish(false);
    }

    const timeout = window.setTimeout(onError, 7000);
    kit.addEventListener("configuration-change", onAuthorized);
    kit.addEventListener("error", onError);
    signal.addEventListener("abort", onError, { once: true });
    if (signal.aborted) onError();
  });
  if (!authorized || signal.aborted) {
    map.destroy();
    return null;
  }

  let pinned: Coordinates = { lat: point.lat, lng: point.lng };
  let isZooming = false;
  let recentering = false;

  const snapToPinned = () => {
    const current = map.center;
    if (Math.abs(current.latitude - pinned.lat) < 0.000001 && Math.abs(current.longitude - pinned.lng) < 0.000001) {
      return;
    }
    recentering = true;
    const coord = new kit.Coordinate(pinned.lat, pinned.lng);
    if (typeof map.setCenterAnimated === "function") {
      map.setCenterAnimated(coord, false);
    } else {
      map.center = coord;
    }
    queueMicrotask(() => {
      recentering = false;
    });
  };

  map.addEventListener("zoom-start", () => {
    isZooming = true;
    events.zooming?.(true);
  });
  map.addEventListener("zoom-end", () => {
    snapToPinned();
    isZooming = false;
    events.zooming?.(false);
  });
  map.addEventListener("scroll-start", () => {
    if (!isZooming && !recentering) events.moving(true);
  });
  map.addEventListener("scroll-end", () => {
    events.moving(false);
    if (recentering) return;
    if (isZooming) {
      snapToPinned();
      return;
    }
    const center = map.center;
    if (Math.abs(center.latitude - pinned.lat) < 0.000001 && Math.abs(center.longitude - pinned.lng) < 0.000001) {
      return;
    }
    pinned = { lat: center.latitude, lng: center.longitude };
    events.move(pinned.lat, pinned.lng, "drag");
  });

  return {
    getCenter: () => ({ ...pinned }),
    centerOn: (lat, lng) => {
      pinned = { lat, lng };
      recentering = true;
      map.setRegionAnimated(regionAt(lat, lng), false);
      queueMicrotask(() => {
        recentering = false;
      });
    },
    zoomBy: (delta) => {
      isZooming = true;
      events.zooming?.(true);
      map.setCameraDistanceAnimated(map.cameraDistance * 2 ** -delta, true);
    },
    destroy: () => map.destroy(),
  };
}

const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const standardTiles = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: osmAttribution,
  maxNativeZoom: 19,
};

function getTileSource() {
  const url = process.env.NEXT_PUBLIC_OSM_TILE_URL?.trim();
  if (!url) return standardTiles;

  let provider: URL;
  try {
    provider = new URL(url, window.location.href);
  } catch {
    return standardTiles;
  }

  const isCarto = /(^|\.)basemaps\.cartocdn\.com$/.test(provider.hostname);
  if (provider.hostname === "tile.openstreetmap.org" || (isCarto && !provider.searchParams.get("key")?.trim())) {
    return standardTiles;
  }

  return {
    url,
    attribution: isCarto
      ? `${osmAttribution} &copy; <a href="https://carto.com/attributions">CARTO</a>`
      : osmAttribution,
    maxNativeZoom: undefined,
  };
}

export function createStreetMap(
  L: typeof import("leaflet"),
  container: HTMLDivElement,
  point: Coordinates,
  events: LocationMapEvents,
  interactive: boolean,
): LocationMapView {
  const map = L.map(container, {
    zoomControl: false,
    scrollWheelZoom: interactive ? "center" : false,
    boxZoom: false,
    inertia: false,
    dragging: interactive,
    touchZoom: interactive ? "center" : false,
    doubleClickZoom: interactive ? "center" : false,
    keyboard: interactive,
  }).setView([point.lat, point.lng], 16);

  const tiles = getTileSource();
  L.tileLayer(tiles.url, {
    subdomains: "abcd",
    maxZoom: 20,
    maxNativeZoom: tiles.maxNativeZoom,
    attribution: tiles.attribution,
    referrerPolicy: "strict-origin-when-cross-origin",
  }).addTo(map);

  let synchronizing = false;
  let resizeFrame = 0;
  const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      synchronizing = true;
      map.invalidateSize({ animate: false });
      synchronizing = false;
    });
  }) : undefined;
  resizeObserver?.observe(container);

  let pinned: Coordinates = { lat: point.lat, lng: point.lng };
  let source: MapInteraction | "zoom" = "map";
  map.on("dragstart", () => {
    source = "drag";
    events.moving(true);
  });
  map.on("dragend", () => events.moving(false));
  map.on("zoomstart", () => {
    source = "zoom";
    events.zooming?.(true);
  });
  map.on("zoomend", () => {
    events.zooming?.(false);
    const current = map.getCenter();
    if (Math.abs(current.lat - pinned.lat) >= 0.000001 || Math.abs(current.lng - pinned.lng) >= 0.000001) {
      synchronizing = true;
      map.setView([pinned.lat, pinned.lng], map.getZoom(), { animate: false });
      synchronizing = false;
    }
  });
  map.on("moveend", () => {
    const interaction = source;
    source = "map";
    if (synchronizing || interaction === "zoom") return;
    const center = map.getCenter();
    pinned = { lat: center.lat, lng: center.lng };
    events.move(pinned.lat, pinned.lng, interaction);
  });

  return {
    getCenter: () => ({ ...pinned }),
    centerOn: (lat, lng) => {
      pinned = { lat, lng };
      synchronizing = true;
      map.stop().setView([lat, lng], 16, { animate: false });
      synchronizing = false;
    },
    zoomBy: (delta) => {
      source = "zoom";
      map.setView([pinned.lat, pinned.lng], map.getZoom() + delta, { animate: true });
    },
    destroy: () => {
      resizeObserver?.disconnect();
      cancelAnimationFrame(resizeFrame);
      map.remove();
    },
  };
}
