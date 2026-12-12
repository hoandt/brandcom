export const GRAB_CARRIER = "grab";

// Current address provider ID and legacy saved-address ID.
const hoChiMinhIds = new Set(["vn_ti29", "vn_1"]);
const hoChiMinhNames = new Set([
  "ho chi minh",
  "ho chi minh city",
  "thanh pho ho chi minh",
  "tp ho chi minh",
  "tp hcm",
  "tphcm",
  "hcmc",
  "sai gon",
  "saigon",
]);

function matchesHoChiMinh(value: unknown) {
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  const name = text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[.\s-]+/g, " ").trim();
  return hoChiMinhIds.has(text) || hoChiMinhNames.has(name);
}

export function isCarrierAvailableForProvince(carrier: string, province: unknown) {
  if (carrier !== GRAB_CARRIER) return true;
  if (typeof province === "string") return matchesHoChiMinh(province);
  if (!province || typeof province !== "object") return false;
  return ("location_id" in province && matchesHoChiMinh(province.location_id))
    || ("name" in province && matchesHoChiMinh(province.name));
}
