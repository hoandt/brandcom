"use client";

import { useQuery } from "@tanstack/react-query";
import type { PancakeIntegrations } from "@/lib/pancake-settings";

export const integrationsEndpoint = "/api/admin/integrations/pancake";
export const pancakeIntegrationsQueryKey = ["admin", "integrations", "pancake"] as const;

export async function requestPancakeIntegrations(options?: RequestInit): Promise<PancakeIntegrations> {
  const response = await fetch(integrationsEndpoint, options);
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? "Could not load Pancake integration settings.");
  return body;
}

export function usePancakeIntegrations() {
  return useQuery({
    queryKey: pancakeIntegrationsQueryKey,
    queryFn: ({ signal }) => requestPancakeIntegrations({ signal }),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}
