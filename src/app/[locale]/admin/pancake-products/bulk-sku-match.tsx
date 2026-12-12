"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SkuMatchEvent, SkuMatchProgress, SkuMatchResult, SkuMatchStatus } from "@/lib/pancake-sku-match";

const resultLabels: Record<SkuMatchStatus, string> = {
  mapped: "New mappings",
  existing: "Already mapped",
  unmatched: "No match",
  ambiguous: "Duplicate SKU",
  unavailable: "Pancake variant locked",
  alreadyLinked: "Linked to another Auria variant",
};

async function streamMatch(shopId: number, onProgress: (progress: SkuMatchProgress) => void) {
  const response = await fetch("/api/admin/pancake/products/bulk-match", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shopId }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error ?? "Could not start bulk matching.");
  }
  if (!response.body) throw new Error("No matching results were received.");

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (buffer + value).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line) continue;
        const event: SkuMatchEvent = JSON.parse(line);
        if (event.type === "error") throw new Error(event.error);
        if (event.type === "result") return event.result;
        onProgress(event.progress);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  throw new Error("The connection ended before the results arrived. Check the catalog or run the match again.");
}

function progressText(progress?: SkuMatchProgress) {
  if (progress?.phase === "fetch") {
    const total = progress.totalPages ? ` of ${progress.totalPages}` : "";
    return `Fetching Pancake catalog · ${progress.pages}${total} pages · ${progress.variants} variants`;
  }
  if (progress?.phase === "compare") return `Comparing ${progress.variants} Pancake variants with Auria SKUs…`;
  if (progress?.phase === "save") return `Saving ${progress.matches} new mappings…`;
  return "Starting SKU match…";
}

function MatchResults({ result }: { result: SkuMatchResult }) {
  return (
    <div className="space-y-3 border-t pt-3">
      <p role="status" className="text-sm font-medium">
        Compared {result.auriaCount} Auria variants with {result.pancakeCount} Pancake variants.
      </p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {Object.entries(resultLabels).map(([status, label]) => (
          <div key={status} className="rounded-md bg-muted/50 px-2.5 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-base font-semibold tabular-nums">{result.counts[status as SkuMatchStatus]}</dd>
          </div>
        ))}
      </dl>
      {result.rows.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">View SKU results</summary>
          <div className="mt-2 max-h-80 overflow-auto rounded-md border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th className="px-2.5 py-2" scope="col">Auria SKU</th>
                  <th className="px-2.5 py-2" scope="col">Pancake SKU</th>
                  <th className="px-2.5 py-2" scope="col">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {result.rows.map(row => (
                  <tr key={row.id}>
                    <td className="px-2.5 py-2">
                      <span className="block font-medium">{row.sku || "—"}</span>
                      <span className="text-muted-foreground">{[row.productName, row.variantName].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="px-2.5 py-2">
                      <span className="block">{row.pancakeSku ?? "—"}</span>
                      {row.pancakeName && <span className="text-muted-foreground">{row.pancakeName}</span>}
                    </td>
                    <td className="px-2.5 py-2">{resultLabels[row.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

export function BulkSkuMatch({ shopId, disabled }: { shopId: number; disabled: boolean }) {
  const client = useQueryClient();
  const [progress, setProgress] = useState<SkuMatchProgress>();
  const match = useMutation({
    mutationFn: () => streamMatch(shopId, setProgress),
    onMutate: () => setProgress(undefined),
    onSettled: () => client.invalidateQueries({ queryKey: ["admin", "pancake-products", "auria", shopId] }),
  });
  const numberOfPages = progress?.phase === "fetch" ? progress.totalPages : undefined;

  return (
    <section className="space-y-3 rounded-md border bg-card p-3" aria-labelledby="bulk-sku-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bulk-sku-heading" className="text-sm font-semibold">Bulk SKU matching</h2>
          <p className="text-sm text-muted-foreground">Save unique SKU matches for this shop. Existing mappings are kept.</p>
        </div>
        <Button type="button" size="sm" variant="outline" className="gap-1.5 rounded-md px-3 tracking-normal"
          disabled={disabled || match.isPending} onClick={() => match.mutate()}>
          <Link2 className="size-4" aria-hidden /> {match.isPending ? "Matching…" : "Match and save by SKU"}
        </Button>
      </div>
      {match.isPending && !match.data && <div className="space-y-1">
        <p role="status" className="text-sm">{progressText(progress)}</p>
        <progress aria-label="Bulk SKU matching progress" className="h-2 w-full accent-primary"
          max={numberOfPages || 1} value={numberOfPages && progress?.phase === "fetch" ? progress.pages : undefined} />
      </div>}
      {match.error && <p role="alert" className="text-sm text-destructive">{match.error.message}</p>}
      {match.data && <MatchResults result={match.data} />}
    </section>
  );
}
