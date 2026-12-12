import { useTranslations } from "next-intl";

export type BogoProduct = {
  id: string;
  name: string;
  status: string;
  images: { url: string }[];
  variants: { id: string; name: string; sku: string }[];
};

export function BogoSkuPicker({ products, selected, onChange, required = false }: {
  products: BogoProduct[];
  selected: string[] | undefined;
  onChange: (ids: string[] | undefined) => void;
  required?: boolean;
}) {
  const t = useTranslations("AdminRewardOffers");
  return (
    <fieldset className="grid gap-3 border border-border p-3">
      {required ? <legend className="px-1 text-sm font-medium">{t("qualifyingSkus")}</legend> : <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={selected !== undefined}
          onChange={(event) => onChange(event.target.checked ? [] : undefined)} />
        Limit to specific SKUs
      </label>}
      {selected && products.map(product => (
        <div key={product.id} role="group" aria-label={product.name} className="grid gap-1.5">
          <span className="text-xs font-medium">{product.name}</span>
          {product.variants.map(variant => (
            <label key={variant.id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={selected.includes(variant.id)}
                onChange={(event) => onChange(event.target.checked
                  ? [...selected, variant.id]
                  : selected.filter(id => id !== variant.id))} />
              <span>{variant.name} · {variant.sku}</span>
            </label>
          ))}
          {!product.variants.length && <span className="text-xs text-muted-foreground">No active SKUs</span>}
        </div>
      ))}
    </fieldset>
  );
}

