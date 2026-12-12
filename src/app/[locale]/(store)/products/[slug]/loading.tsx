import { getTranslations } from "next-intl/server";
import { ProductPageSkeleton } from "./product-page-skeleton";

export default async function Loading() {
  const t = await getTranslations("Product");
  return <ProductPageSkeleton label={t("loading")} />;
}
