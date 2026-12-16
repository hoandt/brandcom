"use client"

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseVoucherDateInput, voucherDateInput } from "@/lib/voucher/voucher-dates";
import { RewardSkuPicker } from "@/components/admin/reward-sku-picker";
import { BogoSkuPicker, type BogoProduct } from "@/components/admin/bogo-sku-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Shuffle, X, Search } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";

interface VoucherBenefit {
  scope: "cart" | "shipping" | "payment" | "bogo";
  type: "fixed_amount" | "percentage" | "free_shipping" | "flat_rate" | "cheapest_free" | "reward_percentage";
  carrier?: string;
  paymentMethod?: string;
  isAutomatic?: boolean;
  value?: number;
  maxDiscountAmount?: number;
  canCombine?: boolean;
  isFlashSale?: boolean;
  variantIds?: string[];
  rewardVariantIds?: string[];
}

function generateCode(length = 8): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < length; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

export default function AdminNewVoucherPage() {
  const router = useRouter();
  const locale = useLocale();
  const rewardT = useTranslations("AdminRewardOffers");
  const queryClient = useQueryClient();

  // Form states
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("active");
  const [startsAt, setStartsAt] = useState(voucherDateInput(Date.now()));
  const [endsAt, setEndsAt] = useState(
    voucherDateInput(Date.now() + 30 * 24 * 60 * 60 * 1000)
  );
  const [minimumCartSubtotal, setMinimumCartSubtotal] = useState("");
  const [totalUsageLimit, setTotalUsageLimit] = useState("");
  const [usagePerCustomer, setUsagePerCustomer] = useState("");

  // Benefit states
  const [scope, setScope] = useState<"cart" | "shipping" | "payment" | "bogo">("cart");
  const [type, setType] = useState<"fixed_amount" | "percentage" | "free_shipping" | "flat_rate" | "cheapest_free" | "reward_percentage">("fixed_amount");
  const [shippingCarrier, setShippingCarrier] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("all_online");
  const [isAutomatic, setIsAutomatic] = useState(true);
  const [benefitValue, setBenefitValue] = useState("");
  const [maxDiscountAmount, setMaxDiscountAmount] = useState("");
  const [canCombine, setCanCombine] = useState(false);
  const [isFlashSale, setIsFlashSale] = useState(false);

  // Product targeting
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectedVariantIds, setSelectedVariantIds] = useState<string[]>();
  const [rewardVariantIds, setRewardVariantIds] = useState<string[]>([]);
  const usesRewards = scope === "bogo" && type === "reward_percentage";
  const [productSearch, setProductSearch] = useState("");
  const [showProductPicker, setShowProductPicker] = useState(false);

  const { data: productsData, isPending: productsPending, isError: productsError, refetch: refetchProducts } = useQuery<{ products: BogoProduct[] }>({
    queryKey: ["admin-products-list"],
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const res = await fetch("/api/admin/products/list");
      if (!res.ok) throw new Error("Failed to fetch products");
      return res.json();
    },
    enabled: showProductPicker,
  });

  const search = productSearch.trim().toLowerCase();
  const filteredProducts = (productsData?.products || []).filter(
    (p) =>
      (p.name.toLowerCase().includes(search) || (scope === "bogo" && p.variants.some(v => v.sku.toLowerCase().includes(search)))) &&
      !selectedProductIds.includes(p.id)
  );

  const selectedProducts = (productsData?.products || []).filter((p) =>
    selectedProductIds.includes(p.id)
  );

  const handleScopeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value as "cart" | "shipping" | "payment" | "bogo";
    setScope(val);
    if (val === "bogo") {
      setType("cheapest_free");
      setShowProductPicker(true);
      setStatus("draft");
    } else if (val === "cart") {
      setType("fixed_amount");
    } else if (val === "payment") {
      setType("percentage");
      setIsAutomatic(true);
    } else {
      setType("free_shipping");
      setIsAutomatic(true);
    }
  };

  const handleTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setType(e.target.value as "fixed_amount" | "percentage" | "free_shipping" | "flat_rate" | "cheapest_free" | "reward_percentage");
  };

  const { mutate: saveVoucher, isPending: loading } = useMutation({
    mutationFn: async (payload: object) => {
      const response = await fetch("/api/admin/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save the promotion.");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin-vouchers"] });
      toast.success("Promotion saved");
      router.push(`/${locale}/admin/discounts`);
    },
    onError: (error) => toast.error(error.message),
  });

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!(parseVoucherDateInput(startsAt) < parseVoucherDateInput(endsAt))) {
      toast.error("Start date must be before end date");
      return;
    }

    // Construct benefit JSON
    if (scope === "bogo" && !selectedProductIds.length) {
      toast.error("Select at least one eligible product.");
      return;
    }
    const benefit: VoucherBenefit = { scope, type, canCombine: scope !== "bogo" && canCombine };
    if (scope === "cart" || scope === "bogo") benefit.isFlashSale = isFlashSale;
    if (scope === "bogo" && selectedVariantIds) {
      if (selectedProducts.length !== selectedProductIds.length ||
        selectedProducts.some(product => !product.variants.some(variant => selectedVariantIds.includes(variant.id)))) {
        toast.error("Select at least one SKU for each eligible product.");
        return;
      }
      benefit.variantIds = selectedProducts.flatMap(product =>
        product.variants.filter(variant => selectedVariantIds.includes(variant.id)).map(variant => variant.id));
    }
    if (usesRewards) {
      if (!benefit.variantIds?.length || !rewardVariantIds.length ||
          rewardVariantIds.some(id => benefit.variantIds?.includes(id))) {
        toast.error(rewardT("distinctSkus"));
        return;
      }
      benefit.rewardVariantIds = rewardVariantIds;
    }
    if (scope === "payment") {
      benefit.paymentMethod = paymentMethod;
      benefit.isAutomatic = isAutomatic;
    }
    if (scope === "shipping") {
      benefit.isAutomatic = isAutomatic;
      if (shippingCarrier) benefit.carrier = shippingCarrier;
    }
    if (type !== "free_shipping" && type !== "cheapest_free") {
      const val = Number(benefitValue);
      if (isNaN(val) || val <= 0) {
        toast.error("Benefit value must be greater than 0");
        return;
      }
      benefit.value = val;
    }
    if (scope === "cart" && type === "percentage" && maxDiscountAmount) {
      benefit.maxDiscountAmount = Number(maxDiscountAmount);
    }

    const payload = {
      name,
      description: description || null,
      code,
      status,
      startsAt: parseVoucherDateInput(startsAt).toISOString(),
      endsAt: parseVoucherDateInput(endsAt).toISOString(),
      minimumCartSubtotal: minimumCartSubtotal ? Number(minimumCartSubtotal) : null,
      benefit,
      productIds: selectedProductIds,
      totalUsageLimit: scope !== "bogo" && totalUsageLimit ? Number(totalUsageLimit) : null,
      usagePerCustomer: scope !== "bogo" && usagePerCustomer ? Number(usagePerCustomer) : null,
    };

    saveVoucher(payload);
  };

  return (
    <div className="flex flex-col gap-4 max-w-[800px] mx-auto py-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Create New Voucher</h1>
        <p className="text-muted-foreground text-xs">Configure your new promotional campaign or shipping discount.</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4 bg-card p-4 border border-border rounded-none shadow-none">
        {/* Core Voucher Fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="name" className="text-xs uppercase tracking-wider font-bold">Voucher Name</Label>
            <Input
              id="name"
              required
              placeholder="e.g. Summer Flash Discount"
              className="h-9 rounded-none border-border"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="code" className="text-xs uppercase tracking-wider font-bold">Voucher Code</Label>
            <div className="flex gap-1.5">
              <Input
                id="code"
                required
                placeholder="e.g. SUMMER50"
                className="h-9 rounded-none border-border font-mono font-bold uppercase flex-1"
                value={code}
                onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
              />
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-none px-2.5 shrink-0"
                onClick={() => setCode(generateCode())}
                title="Auto-generate code"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Description */}
        <div className="grid gap-1.5">
          <Label htmlFor="description" className="text-xs uppercase tracking-wider font-bold">Description (Optional)</Label>
          <textarea
            id="description"
            placeholder="Internal note about this voucher campaign..."
            className="h-16 px-3 py-2 border border-border bg-background outline-none text-sm w-full rounded-none resize-none"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {/* Benefit Settings */}
        <div className="p-3 border border-border bg-muted/10 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-widest text-primary border-b border-border pb-1.5">Benefit Configuration</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="benefit-scope" className="text-xs font-bold uppercase">Discount Target</Label>
              <select
                className="h-9 px-3 border border-border bg-background outline-none text-sm w-full rounded-none"
                id="benefit-scope"
                value={scope}
                onChange={handleScopeChange}
              >
                <option value="cart">Cart Subtotal</option>
                <option value="shipping">Shipping Fee</option>
                <option value="payment">Payment Method (Online/QR vs COD)</option>
                <option value="bogo">{rewardT("offerScope")}</option>
              </select>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="benefit-type" className="text-xs font-bold uppercase">Benefit Type</Label>
              <select
                className="h-9 px-3 border border-border bg-background outline-none text-sm w-full rounded-none"
                id="benefit-type"
                value={type}
                onChange={handleTypeChange}
              >
                {scope === "bogo" ? (
                  <>
                    <option value="cheapest_free">Lower-priced item free</option>
                    <option value="reward_percentage">{rewardT("benefitType")}</option>
                  </>
                ) : scope === "cart" ? (
                  <>
                    <option value="fixed_amount">Fixed Amount Discount</option>
                    <option value="percentage">Percentage Discount</option>
                  </>
                ) : scope === "payment" ? (
                  <>
                    <option value="percentage">Percentage Discount (%)</option>
                    <option value="fixed_amount">Fixed Amount Discount (đ)</option>
                  </>
                ) : (
                  <>
                    <option value="free_shipping">Free Shipping</option>
                    <option value="flat_rate">Flat Shipping Fee (đ)</option>
                    <option value="fixed_amount">Fixed Shipping Discount</option>
                  </>
                )}
              </select>
            </div>
          </div>

          {scope === "bogo" && (
            <p className="text-sm text-muted-foreground">
              {usesRewards
                ? rewardT("explanation")
                : "For every two items from the selected products, the lower-priced item is free. The discount applies automatically in the cart."}
            </p>
          )}
          {(scope === "bogo" || scope === "cart") && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-primary" checked={isFlashSale} onChange={(event) => setIsFlashSale(event.target.checked)} />
              Feature as a Flash Sale
            </label>
          )}
          {scope === "shipping" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-border/40 pt-3">
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase">Shipping Carrier Target</Label>
                <select
                  className="h-9 px-3 border border-border bg-background outline-none text-sm w-full rounded-none"
                  value={shippingCarrier}
                  onChange={(e) => setShippingCarrier(e.target.value)}
                >
                  <option value="">All Standard Carriers (Excludes Instant)</option>
                  <option value="grab">Grab Express (Instant)</option>
                  <option value="spx">SPX Express</option>
                </select>
              </div>
              <div className="flex flex-col justify-center gap-1">
                <label className="flex items-center gap-2 cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={isAutomatic}
                    onChange={(e) => setIsAutomatic(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span className="text-xs font-bold uppercase">Apply automatically</span>
                </label>
                <span className="text-[10px] text-muted-foreground">
                  Applies automatically at checkout once the order meets the minimum subtotal, without requiring a voucher code.
                </span>
              </div>
            </div>
          )}
          {scope === "payment" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-border/40 pt-3">
              <div className="grid gap-1.5">
                <Label className="text-xs font-bold uppercase">Payment Method Target</Label>
                <select
                  className="h-9 px-3 border border-border bg-background outline-none text-sm w-full rounded-none"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  <option value="all_online">All Online / QR Payments (Non-COD)</option>
                  <option value="vnpay">VNPAY / VietQR</option>
                  <option value="cod">Cash on Delivery (COD)</option>
                </select>
              </div>

              <div className="flex flex-col justify-center gap-1">
                <label className="flex items-center gap-2 cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={isAutomatic}
                    onChange={(e) => setIsAutomatic(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span className="text-xs font-bold uppercase">Apply automatically</span>
                </label>
                <span className="text-[10px] text-muted-foreground">Applies automatically when customer selects this payment method at checkout.</span>
              </div>
            </div>
          )}

          {type !== "free_shipping" && type !== "cheapest_free" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="benefitValue" className="text-xs font-bold uppercase">
                  {usesRewards
                    ? rewardT("percentage")
                    : type === "percentage"
                      ? "Percentage Value (%)"
                      : type === "flat_rate"
                        ? "Flat Shipping Fee (đ)"
                        : "Discount Value (đ)"}
                </Label>
                <Input
                  id="benefitValue"
                  type="number"
                  required
                  min={usesRewards ? 1 : undefined}
                  max={usesRewards ? 100 : undefined}
                  placeholder={usesRewards ? "50" : type === "percentage" ? "15" : "50000"}
                  className="h-9 rounded-none"
                  value={benefitValue}
                  onChange={(e) => setBenefitValue(e.target.value)}
                />
              </div>

              {scope === "cart" && type === "percentage" && (
                <div className="grid gap-1.5">
                  <Label htmlFor="maxDiscountAmount" className="text-xs font-bold uppercase">Max Discount Cap (đ - Optional)</Label>
                  <Input
                    id="maxDiscountAmount"
                    type="number"
                    placeholder="e.g. 100000"
                    className="h-9 rounded-none"
                    value={maxDiscountAmount}
                    onChange={(e) => setMaxDiscountAmount(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {scope !== "bogo" && <label className="flex cursor-pointer items-start gap-3 border border-border bg-background p-3">
            <input
              type="checkbox"
              checked={canCombine}
              onChange={(event) => setCanCombine(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-primary"
            />
            <span>
              <span className="block text-xs font-bold uppercase">Can use together</span>
              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                Allow this voucher to be combined with other vouchers that also enable this option.
              </span>
            </span>
          </label>}
        </div>

        {/* Product Targeting */}
        <div className="p-3 border border-border bg-muted/10 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-widest text-primary border-b border-border pb-1.5">Product Targeting</h3>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="productScope"
                disabled={scope === "bogo"}
                checked={scope !== "bogo" && selectedProductIds.length === 0 && !showProductPicker}
                onChange={() => {
                  setSelectedProductIds([]);
                  setShowProductPicker(false);
                }}
                className="accent-primary"
              />
              <span className="text-xs font-medium">All products</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="productScope"
                checked={selectedProductIds.length > 0 || showProductPicker}
                onChange={() => setShowProductPicker(true)}
                className="accent-primary"
              />
              <span className="text-xs font-medium">Specific products</span>
            </label>
          </div>

          {(showProductPicker || selectedProductIds.length > 0) && (
            <div className="space-y-2">
              {productsPending && <p role="status" className="text-xs text-muted-foreground">Loading products…</p>}
              {productsError && <p role="alert" className="text-xs text-destructive">Could not load products.{" "}
                <button type="button" className="underline" onClick={() => void refetchProducts()}>Retry</button>
              </p>}
              {/* Selected products */}
              {selectedProducts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedProducts.map((p) => (
                    <span
                      key={p.id}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-primary/10 text-primary text-[11px] font-medium"
                    >
                      {p.name}
                      <button
                        type="button"
                        onClick={() => setSelectedProductIds((prev) => prev.filter((id) => id !== p.id))}
                        className="hover:text-destructive"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Search + Dropdown */}
              <div className="relative">
                <div className="flex items-center border border-border bg-background">
                  <Search className="w-3.5 h-3.5 ml-2.5 text-muted-foreground" />
                  <input
                    type="text"
                    placeholder={scope === "bogo" ? "Search products or SKUs..." : "Search products..."}
                    className="h-8 px-2 outline-none text-xs w-full bg-transparent"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    onFocus={() => setShowProductPicker(true)}
                  />
                </div>
                {showProductPicker && (scope !== "bogo" || search) && filteredProducts.length > 0 && (
                  <div className="absolute z-10 w-full mt-0.5 border border-border bg-card shadow-md max-h-[200px] overflow-y-auto">
                    {filteredProducts.slice(0, 20).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="flex items-center gap-2 w-full px-2.5 py-1.5 text-xs hover:bg-muted/50 text-left"
                        onClick={() => {
                          setSelectedProductIds((prev) => [...prev, p.id]);
                          setProductSearch("");
                        }}
                      >
                        {p.images[0] && (
                          <img src={p.images[0].url} alt={p.name} className="w-6 h-6 object-cover border border-border" />
                        )}
                        <span className="truncate">{p.name}</span>
                        <span className="ml-auto text-[10px] text-muted-foreground uppercase">{p.status}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {scope === "bogo" && selectedProducts.length > 0 && (
                <BogoSkuPicker products={selectedProducts} required={usesRewards}
                  selected={usesRewards ? selectedVariantIds ?? [] : selectedVariantIds} onChange={setSelectedVariantIds} />
              )}
              {usesRewards && productsData && (
                <RewardSkuPicker products={productsData.products} selected={rewardVariantIds}
                  qualifying={selectedVariantIds ?? []} onChange={setRewardVariantIds} />
              )}
            </div>
          )}
        </div>

        {/* Campaign Rules & Spacing */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="minimumCartSubtotal" className="text-xs font-bold uppercase">Min Order Subtotal (đ)</Label>
            <Input
              id="minimumCartSubtotal"
              type="number"
              placeholder="e.g. 150000"
              className="h-9 rounded-none"
              value={minimumCartSubtotal}
              onChange={(e) => setMinimumCartSubtotal(e.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="totalUsageLimit" className="text-xs font-bold uppercase">Total Usage Limit</Label>
            <Input
              id="totalUsageLimit"
              disabled={scope === "bogo"}
              type="number"
              placeholder="e.g. 500 (Optional)"
              className="h-9 rounded-none"
              value={totalUsageLimit}
              onChange={(e) => setTotalUsageLimit(e.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="usagePerCustomer" className="text-xs font-bold uppercase">Usage Per Customer</Label>
            <Input
              id="usagePerCustomer"
              disabled={scope === "bogo"}
              type="number"
              placeholder="e.g. 1 (Optional)"
              className="h-9 rounded-none"
              value={usagePerCustomer}
              onChange={(e) => setUsagePerCustomer(e.target.value)}
            />
          </div>
        </div>

        {/* Date Ranges & Status */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="promotion-status" className="text-xs font-bold uppercase">Status</Label>
            <select
              className="h-9 px-3 border border-border bg-background outline-none text-sm w-full rounded-none"
              id="promotion-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="active">Active</option>
              <option value="draft">Draft (Inactive)</option>
              <option value="paused">Paused (Inactive)</option>
            </select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="startsAt" className="text-xs font-bold uppercase">Starts At (UTC+7)</Label>
            <Input
              id="startsAt"
              type="datetime-local"
              required
              className="h-9 rounded-none text-xs"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="endsAt" className="text-xs font-bold uppercase">Ends At (UTC+7)</Label>
            <Input
              id="endsAt"
              type="datetime-local"
              required
              className="h-9 rounded-none text-xs"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>
        </div>

        {/* Form Actions */}
        <div className="flex justify-end gap-3 pt-4 border-t border-border">
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-none px-6 text-xs uppercase font-bold tracking-wider"
            onClick={() => router.push(`/${locale}/admin/discounts`)}
            disabled={loading}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="h-9 rounded-none px-8 text-xs uppercase font-bold tracking-wider"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                Creating...
              </>
            ) : (
              "Create Voucher"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
