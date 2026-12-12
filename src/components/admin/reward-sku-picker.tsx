import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import type { BogoProduct } from "./bogo-sku-picker";

export function RewardSkuPicker({ products, selected, qualifying, onChange }: {
  products: BogoProduct[];
  selected: string[];
  qualifying: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useTranslations("AdminRewardOffers");
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const variants = products.flatMap(product =>
    product.variants.map(variant => ({ ...variant, productName: product.name })));
  const shown = variants.filter(variant => selected.includes(variant.id) ||
    (search && [variant.productName, variant.name, variant.sku].some(value => value.toLowerCase().includes(search))));

  return (
    <fieldset className="grid gap-2 border border-border bg-background p-3">
      <legend className="px-1 text-sm font-medium">{t("rewardSkus")}</legend>
      <Input aria-label={t("searchLabel")} placeholder={t("searchPlaceholder")}
        value={query} onChange={event => setQuery(event.target.value)} />
      <div className="grid max-h-56 gap-1 overflow-y-auto">
        {shown.map(variant => {
          const checked = selected.includes(variant.id);
          const isTrigger = qualifying.includes(variant.id);
          return (
            <label key={variant.id} className="flex items-start gap-2 px-2 py-1.5 text-sm hover:bg-muted">
              <input type="checkbox" className="mt-1 accent-primary" checked={checked} disabled={isTrigger && !checked}
                onChange={() => onChange(checked ? selected.filter(id => id !== variant.id) : [...selected, variant.id])} />
              <span>
                {variant.productName}
                <span className="block text-xs text-muted-foreground">{variant.name} · {variant.sku}{isTrigger && ` · ${t("qualifyingSku")}`}</span>
              </span>
            </label>
          );
        })}
      </div>
      {!shown.length && <p className="text-xs text-muted-foreground">{search ? t("noMatches") : t("searchToAdd")}</p>}
    </fieldset>
  );
}
