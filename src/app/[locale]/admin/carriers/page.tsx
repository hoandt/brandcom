"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations, useLocale } from "next-intl";
import {
  Clock,
  Search,
  Settings,
  Edit2,
  Trash2,
  RefreshCw,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { CarrierScheduleEditor } from "@/components/admin/carrier-schedule-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type { CarrierItem } from "@/app/api/admin/carriers/route";
import { GRAB_CARRIER } from "@/lib/shipping/carrier-availability";
import {
  DEFAULT_CARRIER_SCHEDULE,
  getCarrierScheduleStatus,
  type CarrierOperatingSchedule,
} from "@/lib/shipping/carrier-schedule";
import { cn, formatPrice } from "@/lib/utils";

const serviceTypes = [
  { id: 1, label: "standard" },
  { id: 2, label: "express" },
  { id: 3, label: "economy" },
] as const;

const desktopColumn = "hidden @min-[54rem]:table-cell";
const selectClassName = "h-9 rounded-md border border-input bg-card px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring";

export default function AdminCarriersPage() {
  const t = useTranslations("AdminCarriers");
  const locale = useLocale();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  // Modals
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingCarrier, setEditingCarrier] = useState<CarrierItem | null>(null);
  const [schedulingCarrier, setSchedulingCarrier] = useState<CarrierItem | null>(null);
  const [quickSchedule, setQuickSchedule] = useState<CarrierOperatingSchedule>(DEFAULT_CARRIER_SCHEDULE);
  const [deletingCarrier, setDeletingCarrier] = useState<CarrierItem | null>(null);

  // Form Fields
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [serviceTypeId, setServiceTypeId] = useState<number>(1);
  const [baseFee, setBaseFee] = useState<number>(25000);
  const [estimatedDelivery, setEstimatedDelivery] = useState("1-3 business days");
  const [trackingUrlTemplate, setTrackingUrlTemplate] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [operatingSchedule, setOperatingSchedule] = useState<CarrierOperatingSchedule>(DEFAULT_CARRIER_SCHEDULE);

  // ── 1. Fetch Carriers from DB ────────────────────────────────
  const { data, isPending, isFetching, isError, refetch } = useQuery<{ carriers: CarrierItem[] }>({
    queryKey: ["admin-carriers"],
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/admin/carriers", { signal });
      if (!res.ok) throw new Error("Failed to fetch carriers");
      return res.json();
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const carriers = data?.carriers ?? [];

  // ── 2. Mutations ──────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: async (payload: {
      code: string;
      name: string;
      serviceType: number;
      baseFee: number;
      estimatedDelivery: string;
      trackingUrlTemplate: string;
      enabled: boolean;
      operatingSchedule?: CarrierOperatingSchedule | null;
    }) => {
      const res = await fetch("/api/admin/carriers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || "Failed to create carrier");
      }
      return res.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-carriers"] }),
        queryClient.invalidateQueries({ queryKey: ["shipping-carriers"] }),
      ]);
      toast.success(t("created"));
      setIsAddOpen(false);
      resetForm();
    },
    onError: (err: Error) => {
      toast.error(err.message || t("saveError"));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (payload: {
      carrier: string;
      name?: string;
      enabled: boolean;
      baseFee: number;
      serviceType: number;
      estimatedDelivery?: string;
      trackingUrlTemplate?: string;
      operatingSchedule?: CarrierOperatingSchedule | null;
    }) => {
      const res = await fetch("/api/admin/carriers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed to update carrier");
      return res.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-carriers"] }),
        queryClient.invalidateQueries({ queryKey: ["shipping-carriers"] }),
      ]);
      toast.success(t("updated"));
      setEditingCarrier(null);
      setSchedulingCarrier(null);
    },
    onError: () => {
      toast.error(t("saveError"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await fetch(`/api/admin/carriers?code=${encodeURIComponent(code)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete carrier");
      return res.json();
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-carriers"] }),
        queryClient.invalidateQueries({ queryKey: ["shipping-carriers"] }),
      ]);
      toast.success(t("deleted"));
      setDeletingCarrier(null);
    },
    onError: () => {
      toast.error(t("deleteError"));
    },
  });

  const resetForm = () => {
    setCode("");
    setName("");
    setServiceTypeId(1);
    setBaseFee(25000);
    setEstimatedDelivery("1-3 business days");
    setTrackingUrlTemplate("");
    setEnabled(true);
    setOperatingSchedule(DEFAULT_CARRIER_SCHEDULE);
  };

  const handleOpenAdd = () => {
    resetForm();
    setIsAddOpen(true);
  };

  const handleOpenEdit = (item: CarrierItem) => {
    setEditingCarrier(item);
    setCode(item.code);
    setName(item.name);
    setServiceTypeId(item.serviceTypeId);
    setBaseFee(item.baseFee);
    setEstimatedDelivery(item.estimatedDelivery);
    setTrackingUrlTemplate(item.trackingUrlTemplate);
    setEnabled(item.enabled);
    setOperatingSchedule(item.operatingSchedule ?? DEFAULT_CARRIER_SCHEDULE);
  };

  const handleOpenSchedule = (item: CarrierItem) => {
    setSchedulingCarrier(item);
    setQuickSchedule(item.operatingSchedule ?? { ...DEFAULT_CARRIER_SCHEDULE, enabled: true });
  };

  const validateSchedule = (schedule: CarrierOperatingSchedule) => {
    if (!schedule.enabled) return true;
    if (schedule.windows.some((window) => !window.start || !window.end || window.start === window.end)) {
      toast.error(t("scheduleInvalidWindow"));
      return false;
    }
    return true;
  };

  const handleSaveAdd = () => {
    if (!code.trim() || !name.trim()) {
      toast.error(t("invalidCarrier"));
      return;
    }
    if (!validateSchedule(operatingSchedule)) return;
    createMutation.mutate({
      code: code.trim(),
      name: name.trim(),
      serviceType: serviceTypeId,
      baseFee,
      estimatedDelivery: estimatedDelivery.trim(),
      trackingUrlTemplate: trackingUrlTemplate.trim(),
      enabled,
      operatingSchedule,
    });
  };

  const handleSaveEdit = () => {
    if (!editingCarrier || !name.trim()) return;
    if (!validateSchedule(operatingSchedule)) return;
    updateMutation.mutate({
      carrier: editingCarrier.code,
      name: name.trim(),
      enabled,
      baseFee,
      serviceType: serviceTypeId,
      estimatedDelivery: estimatedDelivery.trim(),
      trackingUrlTemplate: trackingUrlTemplate.trim(),
      operatingSchedule,
    });
  };

  const handleSaveQuickSchedule = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!schedulingCarrier) return;
    if (!validateSchedule(quickSchedule)) return;
    updateMutation.mutate({
      carrier: schedulingCarrier.code,
      name: schedulingCarrier.name,
      enabled: schedulingCarrier.enabled,
      baseFee: schedulingCarrier.baseFee,
      serviceType: schedulingCarrier.serviceTypeId,
      estimatedDelivery: schedulingCarrier.estimatedDelivery,
      trackingUrlTemplate: schedulingCarrier.trackingUrlTemplate,
      operatingSchedule: quickSchedule,
    });
  };

  function serviceLabel(carrier: CarrierItem) {
    const type = serviceTypes.find(({ id }) => id === carrier.serviceTypeId);
    return type ? t(type.label) : carrier.serviceType;
  }

  function apiStatus(carrier: CarrierItem) {
    if (!carrier.isApiIntegrated) return t("manual");
    return t(carrier.isApiConfigured ? "configured" : "notConfigured");
  }

  const searchTerm = search.trim().toLocaleLowerCase(locale);
  const filteredCarriers = carriers.filter((carrier) =>
    (statusFilter === "all" || carrier.enabled === (statusFilter === "active"))
    && [carrier.name, carrier.code, carrier.serviceType, serviceLabel(carrier)]
      .some((value) => value.toLocaleLowerCase(locale).includes(searchTerm)),
  );
  const activeCount = carriers.filter(({ enabled }) => enabled).length;
  const expressCount = carriers.filter(({ serviceTypeId, enabled }) => serviceTypeId === 2 && enabled).length;
  const apiCount = carriers.filter(({ isApiIntegrated, isApiConfigured }) => isApiIntegrated && isApiConfigured).length;
  const metrics = [
    { label: t("totalCarriers"), value: carriers.length },
    { label: t("checkoutEnabled"), value: activeCount },
    { label: t("expressEnabled"), value: expressCount },
    { label: t("apiConnected"), value: apiCount },
  ];
  const editorOpen = isAddOpen || editingCarrier !== null;
  const saving = createMutation.isPending || updateMutation.isPending;
  const mutating = saving || deleteMutation.isPending;

  function closeEditor() {
    setIsAddOpen(false);
    setEditingCarrier(null);
  }

  function saveCarrier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editingCarrier) handleSaveEdit();
    else handleSaveAdd();
  }

  return (
    <div className="@container min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="xs"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="h-9 gap-1.5 rounded-md border-input bg-card px-2.5 tracking-normal text-foreground shadow-none hover:bg-muted hover:text-foreground"
          >
            <RefreshCw className={cn("size-3.5", isFetching && "motion-safe:animate-spin")} aria-hidden="true" />
            {t("refresh")}
          </Button>
          <Button size="xs" onClick={handleOpenAdd} disabled={mutating} className="h-9 gap-1.5 rounded-md px-3 tracking-normal shadow-none">
            <Plus className="size-4" aria-hidden="true" />
            {t("add")}
          </Button>
        </div>
      </div>

      <dl aria-busy={isPending} className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border @min-[38rem]:grid-cols-4">
        {metrics.map(({ label, value }) => (
          <div key={label} className="min-w-0 bg-card px-3 py-2.5 sm:px-4">
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-xl leading-6 font-semibold tabular-nums">
              {isPending ? <Skeleton className="h-6 w-6 rounded-sm" /> : data ? value : "—"}
            </dd>
          </div>
        ))}
      </dl>

      <section aria-label={t("carrierList")} className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-full flex-1 sm:min-w-36 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              aria-label={t("search")}
              placeholder={t("search")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-9 rounded-md pl-8 text-sm"
            />
          </div>
          <select
            aria-label={t("status")}
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            className={selectClassName}
          >
            <option value="all">{t("allStatuses")}</option>
            <option value="active">{t("active")}</option>
            <option value="inactive">{t("inactive")}</option>
          </select>
          {data && (
            <span className="ml-auto text-xs text-muted-foreground tabular-nums" role="status">
              {t("resultCount", { count: filteredCarriers.length, total: carriers.length })}
            </span>
          )}
        </div>

        {isError && (
          <p role="alert" className="m-0 border-b px-4 py-3 text-sm text-destructive">{t("loadError")}</p>
        )}
        <Table aria-label={t("carrierList")} aria-busy={isPending}>
          <TableHeader className="bg-muted/65 text-xs">
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className="h-9 px-3 text-muted-foreground sm:px-4">{t("name")}</TableHead>
              <TableHead scope="col" className={cn(desktopColumn, "h-9 text-muted-foreground")}>{t("serviceType")}</TableHead>
              <TableHead scope="col" className={cn(desktopColumn, "h-9 text-muted-foreground")}>{t("estimatedDelivery")}</TableHead>
              <TableHead scope="col" className={cn(desktopColumn, "h-9 text-right text-muted-foreground")}>{t("baseFee")}</TableHead>
              <TableHead scope="col" className="h-9 text-muted-foreground">{t("checkout")}</TableHead>
              <TableHead scope="col" className={cn(desktopColumn, "h-9 text-muted-foreground")}>{t("schedule")}</TableHead>
              <TableHead scope="col" className={cn(desktopColumn, "h-9 text-muted-foreground")}>{t("apiIntegrated")}</TableHead>
              <TableHead scope="col" className="h-9 pr-3 text-right text-muted-foreground sm:pr-4">{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && [0, 1, 2].map((index) => (
              <TableRow key={index} aria-hidden="true" className="hover:bg-transparent">
                <TableCell className="px-3 py-3 sm:px-4"><Skeleton className="h-8 w-20 rounded-md" /></TableCell>
                <TableCell className={desktopColumn}><Skeleton className="h-4 w-20" /></TableCell>
                <TableCell className={desktopColumn}><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell className={desktopColumn}><Skeleton className="ml-auto h-4 w-14" /></TableCell>
                <TableCell><Skeleton className="h-4 w-8 rounded-full" /></TableCell>
                <TableCell className={desktopColumn}><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                <TableCell className={desktopColumn}><Skeleton className="h-4 w-16" /></TableCell>
                <TableCell className="pr-3 sm:pr-4"><Skeleton className="ml-auto h-7 w-16 rounded-md" /></TableCell>
              </TableRow>
            ))}
            {data && filteredCarriers.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="px-4 py-8 text-center whitespace-normal text-muted-foreground">
                  {t("empty")}
                </TableCell>
              </TableRow>
            )}
            {filteredCarriers.map((carrier) => {
              const fee = formatPrice(carrier.baseFee, locale, "VND");
              const service = serviceLabel(carrier);
              const estimate = carrier.estimatedDelivery === "1-3 business days" ? t("standardEstimate") : carrier.estimatedDelivery;
              const integration = apiStatus(carrier);
              const serviceArea = carrier.code === GRAB_CARRIER ? t("grabServiceArea") : null;
              const scheduleStatus = getCarrierScheduleStatus(carrier.operatingSchedule);

              return (
                <TableRow key={carrier.id} className="hover:bg-muted/40">
                  <th scope="row" className="px-3 py-2.5 text-left font-normal sm:px-4">
                    <span className="block font-semibold break-words">{carrier.name}</span>
                    {carrier.name.toLowerCase() !== carrier.code.toLowerCase() && (
                      <span className="block font-mono text-xs break-all text-muted-foreground">{carrier.code}</span>
                    )}
                    <span className="mt-1 block text-xs leading-relaxed break-words text-muted-foreground @min-[54rem]:hidden">
                      {service} · {estimate} · <span className="whitespace-nowrap tabular-nums">{fee}</span>
                      {serviceArea && <span className="block">{serviceArea}</span>}
                      {scheduleStatus.isScheduled && (
                        <span className="block">
                          {scheduleStatus.windowsLabel} · {t(scheduleStatus.isOpen ? "scheduleOpenBadge" : "scheduleClosedBadge")}
                        </span>
                      )}
                      {carrier.isApiIntegrated && <span className="block">{t("apiIntegrated")} · {integration}</span>}
                    </span>
                  </th>
                  <TableCell className={cn(desktopColumn, "whitespace-normal")}>
                    {service}
                    {serviceArea && <span className="block text-xs text-muted-foreground">{serviceArea}</span>}
                  </TableCell>
                  <TableCell className={cn(desktopColumn, "max-w-52 whitespace-normal break-words")}>{estimate}</TableCell>
                  <TableCell className={cn(desktopColumn, "text-right font-medium tabular-nums")}>{fee}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={carrier.enabled}
                        disabled={mutating}
                        onCheckedChange={(checked) => updateMutation.mutate({
                          carrier: carrier.code,
                          enabled: checked,
                          baseFee: carrier.baseFee,
                          serviceType: carrier.serviceTypeId,
                        })}
                        aria-label={t("toggleCheckout", { name: carrier.name })}
                      />
                      <span className={cn("hidden text-xs @min-[54rem]:inline", carrier.enabled ? "font-medium text-primary" : "text-muted-foreground")}>
                        {t(carrier.enabled ? "active" : "inactive")}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className={cn(desktopColumn, "whitespace-normal")}>
                    <button
                      type="button"
                      onClick={() => handleOpenSchedule(carrier)}
                      disabled={mutating}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                        scheduleStatus.isScheduled
                          ? scheduleStatus.isOpen
                            ? "border-primary/25 bg-primary/[0.06] text-primary hover:bg-primary/10"
                            : "border-border bg-muted/70 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                          : "border-border/80 bg-white text-muted-foreground hover:border-primary/30 hover:text-primary",
                      )}
                    >
                      <Clock className="size-3 shrink-0" aria-hidden="true" />
                      {scheduleStatus.isScheduled ? (
                        <span className="tabular-nums">
                          {scheduleStatus.windowsLabel} · {t(scheduleStatus.isOpen ? "scheduleOpenBadge" : "scheduleClosedBadge")}
                        </span>
                      ) : (
                        <span>{t("scheduleAlways")}</span>
                      )}
                    </button>
                  </TableCell>
                  <TableCell className={cn(desktopColumn, "text-xs", carrier.isApiIntegrated && carrier.isApiConfigured ? "font-medium text-primary" : "text-muted-foreground")}>
                    {integration}
                  </TableCell>
                  <TableCell className="pr-3 sm:pr-4">
                    <div className="flex justify-end gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => handleOpenSchedule(carrier)}
                        disabled={mutating}
                        className={cn(
                          "rounded-md",
                          scheduleStatus.isScheduled ? "text-primary" : "text-muted-foreground",
                        )}
                        aria-label={t("scheduleEdit", { name: carrier.name })}
                        title={t("schedule")}
                      >
                        <Clock className="size-4" aria-hidden="true" />
                      </Button>
                      {carrier.code.toLowerCase() === "spx" && (
                        <Button
                          render={<Link href={`/${locale}/admin/settings/shipping`} />}
                          variant="ghost"
                          size="icon-xs"
                          className="rounded-md text-muted-foreground"
                          aria-label={t("apiSettings")}
                          title={t("apiSettings")}
                        >
                          <Settings className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => handleOpenEdit(carrier)}
                        disabled={mutating}
                        className="rounded-md text-muted-foreground"
                        aria-label={t("editCarrier", { name: carrier.name })}
                        title={t("edit")}
                      >
                        <Edit2 className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setDeletingCarrier(carrier)}
                        disabled={mutating}
                        className="rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        aria-label={t("deleteCarrier", { name: carrier.name })}
                        title={t("delete")}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {isPending && <p role="status" className="sr-only">{t("loading")}</p>}
      </section>

      <Dialog open={editorOpen} onOpenChange={(open) => { if (!open) closeEditor(); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-lg">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-lg leading-snug font-semibold">
              {editingCarrier ? t("editCarrier", { name: editingCarrier.name }) : t("add")}
            </DialogTitle>
            <DialogDescription className="sr-only">{t("subtitle")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={saveCarrier} className="grid gap-4">
            {!editingCarrier && (
              <div className="grid gap-1.5">
                <Label htmlFor="carrier-code">{t("code")}</Label>
                <Input id="carrier-code" required maxLength={30} value={code} onChange={(event) => setCode(event.target.value)} className="h-9 rounded-lg" />
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="carrier-name">{t("name")}</Label>
              <Input id="carrier-name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} className="h-9 rounded-lg" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor="carrier-service">{t("serviceType")}</Label>
                <select id="carrier-service" value={serviceTypeId} onChange={(event) => setServiceTypeId(Number(event.target.value))} className={selectClassName}>
                  {serviceTypes.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
                </select>
              </div>
              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor="carrier-fee">{t("baseFee")} (VND)</Label>
                <Input id="carrier-fee" type="number" required min={0} value={baseFee} onChange={(event) => setBaseFee(Number(event.target.value) || 0)} className="h-9 rounded-lg tabular-nums" />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="carrier-estimate">{t("estimatedDelivery")}</Label>
              <Input id="carrier-estimate" maxLength={100} value={estimatedDelivery} onChange={(event) => setEstimatedDelivery(event.target.value)} className="h-9 rounded-lg" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="carrier-tracking">{t("trackingUrl")}</Label>
              <Input id="carrier-tracking" maxLength={500} value={trackingUrlTemplate} onChange={(event) => setTrackingUrlTemplate(event.target.value)} className="h-9 rounded-lg" />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/40 px-3.5 py-2.5">
              <Label htmlFor="carrier-enabled">{t("checkoutEnabled")}</Label>
              <Switch id="carrier-enabled" checked={enabled} onCheckedChange={setEnabled} />
            </div>

            <CarrierScheduleEditor
              value={operatingSchedule}
              onChange={setOperatingSchedule}
              disabled={saving}
            />

            <DialogFooter className="p-4">
              <Button type="button" variant="outline" size="xs" onClick={closeEditor} className="rounded-lg border-input bg-card tracking-normal text-foreground">
                {t("cancel")}
              </Button>
              <Button type="submit" size="xs" disabled={saving} className="rounded-lg tracking-normal">
                {t(saving ? "saving" : "save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={schedulingCarrier !== null} onOpenChange={(open) => { if (!open) setSchedulingCarrier(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-lg">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-lg leading-snug font-semibold">
              {schedulingCarrier && t("scheduleEdit", { name: schedulingCarrier.name })}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("scheduleSubtitle")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveQuickSchedule} className="grid gap-4">
            <CarrierScheduleEditor
              value={quickSchedule}
              onChange={setQuickSchedule}
              disabled={saving}
            />

            <DialogFooter className="p-4">
              <Button type="button" variant="outline" size="xs" onClick={() => setSchedulingCarrier(null)} className="rounded-lg border-input bg-card tracking-normal text-foreground">
                {t("cancel")}
              </Button>
              <Button type="submit" size="xs" disabled={saving} className="rounded-lg tracking-normal">
                {t(saving ? "saving" : "save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deletingCarrier !== null} onOpenChange={(open) => { if (!open) setDeletingCarrier(null); }}>
        <DialogContent className="rounded-lg sm:max-w-sm">
          <DialogHeader className="pr-8">
            <DialogTitle className="text-lg leading-snug font-semibold">
              {deletingCarrier && t("deleteConfirm", { name: deletingCarrier.name })}
            </DialogTitle>
            <DialogDescription>{t("deleteDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="p-3">
            <Button type="button" variant="outline" size="xs" onClick={() => setDeletingCarrier(null)} className="rounded-md border-input bg-card tracking-normal text-foreground">
              {t("cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="xs"
              onClick={() => deletingCarrier && deleteMutation.mutate(deletingCarrier.code)}
              disabled={deleteMutation.isPending}
              className="rounded-md tracking-normal"
            >
              {t(deleteMutation.isPending ? "deleting" : "delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
