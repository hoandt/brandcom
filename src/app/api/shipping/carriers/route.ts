import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { DEFAULT_TENANT_ID, getStoreSettings } from "@/lib/store-settings";
import {
  getCarrierScheduleStatus,
  parseCarrierOperatingSchedule,
} from "@/lib/shipping/carrier-schedule";
import { getQuickOrderShippingFee } from "@/lib/shipping/settings";
import { noStoreHeaders } from "@/lib/storefront-cache";

export async function GET() {
  try {
    const [settings, storeSettings] = await Promise.all([
      prisma.carrierSettings.findMany({
        where: { tenantId: DEFAULT_TENANT_ID, enabled: true },
        select: {
          carrier: true,
          senderName: true,
          serviceType: true,
          defaultCodAmount: true,
          defaultDeliverInstruction: true,
          operatingSchedule: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      getStoreSettings(),
    ]);

    const now = new Date();
    const activeCarriers = settings.map((s) => {
      let sla = "1-3 business days";
      if (s.defaultDeliverInstruction) {
        try {
          const meta = JSON.parse(s.defaultDeliverInstruction);
          if (meta.sla) sla = meta.sla;
        } catch {
          sla = s.defaultDeliverInstruction;
        }
      }

      const schedule = parseCarrierOperatingSchedule(s.operatingSchedule);
      const scheduleStatus = getCarrierScheduleStatus(schedule, now);

      return {
        id: s.carrier,
        name: s.senderName || s.carrier.toUpperCase(),
        serviceType: s.serviceType,
        baseFee: s.defaultCodAmount,
        quickOrderFee: getQuickOrderShippingFee(s, storeSettings.fallbackShippingFee),
        estimatedDelivery: sla,
        operatingSchedule: schedule,
        isAvailableNow: scheduleStatus.isOpen,
        operatingHoursLabel: scheduleStatus.windowsLabel || null,
        nextOpenTime: scheduleStatus.nextOpenTime,
        nextOpenDay: scheduleStatus.nextOpenDay,
        nextOpenIsToday: scheduleStatus.nextOpenIsToday,
        nextOpenIsTomorrow: scheduleStatus.nextOpenIsTomorrow,
      };
    });

    return NextResponse.json(
      { carriers: activeCarriers },
      { headers: noStoreHeaders },
    );
  } catch (error) {
    console.error("[SHIPPING_CARRIERS_GET]", error);
    return NextResponse.json(
      { error: "Failed to load shipping carriers" },
      { status: 500, headers: noStoreHeaders },
    );
  }
}
