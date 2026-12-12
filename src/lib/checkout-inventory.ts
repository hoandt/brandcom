import { Prisma } from "@/generated/prisma/client";
import { allocateInventory, type InventoryAllocation } from "@/lib/inventory";

type CheckoutInventoryLine = {
  variantId: string;
  quantity: number;
  productName: string;
};

export async function allocateCheckoutInventory(
  tx: Prisma.TransactionClient,
  lines: CheckoutInventoryLine[],
  variantNames: ReadonlyMap<string, string>,
): Promise<InventoryAllocation[][]> {
  const requested = new Map<string, number>();
  for (const { variantId, quantity } of lines) {
    requested.set(variantId, (requested.get(variantId) ?? 0) + quantity);
  }

  const pickupStock = await tx.warehouseInventory.findMany({
    where: {
      variantId: { in: [...requested.keys()] },
      quantity: { gt: 0 },
      warehouse: { isActive: true, isPickup: true },
    },
    select: { id: true, variantId: true, warehouseId: true, quantity: true },
    orderBy: [{ warehouse: { isDefault: "desc" } }, { warehouse: { name: "asc" } }],
  });
  const stockByVariant = new Map<string, typeof pickupStock>();
  for (const row of pickupStock) {
    const stock = stockByVariant.get(row.variantId) ?? [];
    stock.push(row);
    stockByVariant.set(row.variantId, stock);
  }

  // Keep the existing active-warehouse and legacy stock fallback when pickup alone cannot fill the cart.
  const needsFallback = [...requested].some(([variantId, quantity]) =>
    (stockByVariant.get(variantId)?.reduce((sum, row) => sum + row.quantity, 0) ?? 0) < quantity,
  );
  if (needsFallback) {
    const allocations: InventoryAllocation[][] = [];
    for (const item of lines) {
      try {
        allocations.push(await allocateInventory(tx, item.variantId, item.quantity));
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Insufficient inventory";
        throw new Error(`${item.productName} (${variantNames.get(item.variantId)}): ${reason}`);
      }
    }
    return allocations;
  }

  const warehouseDeductions = new Map<string, number>();
  const allocations = lines.map(({ variantId, quantity }) => {
    const lineAllocations: InventoryAllocation[] = [];
    let remaining = quantity;
    for (const row of stockByVariant.get(variantId) ?? []) {
      if (remaining === 0) break;
      if (row.quantity === 0) continue;

      const allocated = Math.min(remaining, row.quantity);
      row.quantity -= allocated;
      remaining -= allocated;
      warehouseDeductions.set(row.id, (warehouseDeductions.get(row.id) ?? 0) + allocated);
      lineAllocations.push({ warehouseId: row.warehouseId, quantity: allocated });
    }
    return lineAllocations;
  });

  // Each row is decremented once, with the stock guard checked under PostgreSQL's row lock.
  const warehouseValues = [...warehouseDeductions].map(([id, quantity]) => Prisma.sql`(${id}, ${quantity}::int)`);
  const warehouseRows = await tx.$executeRaw`
    UPDATE "WarehouseInventory" AS inventory
    SET quantity = inventory.quantity - allocation.quantity, "updatedAt" = ${new Date()}
    FROM (VALUES ${Prisma.join(warehouseValues)}) AS allocation(id, quantity)
    WHERE inventory.id = allocation.id AND inventory.quantity >= allocation.quantity
  `;
  if (warehouseRows !== warehouseDeductions.size) {
    throw new Error("Inventory changed while placing the order. Please try again.");
  }

  const variantValues = [...requested].map(([id, quantity]) => Prisma.sql`(${id}, ${quantity}::int)`);
  const variantRows = await tx.$executeRaw`
    UPDATE "ProductVariant" AS variant
    SET stock = variant.stock - allocation.quantity
    FROM (VALUES ${Prisma.join(variantValues)}) AS allocation(id, quantity)
    WHERE variant.id = allocation.id
  `;
  if (variantRows !== requested.size) {
    throw new Error("Inventory changed while placing the order. Please try again.");
  }

  return allocations;
}
