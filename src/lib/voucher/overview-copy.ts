import { createTranslator } from "next-intl";
import { ProductOffer } from "../../../messages/vi.json";

export const offerCopy = createTranslator({
  locale: "vi",
  messages: ProductOffer.offersOverview,
});
