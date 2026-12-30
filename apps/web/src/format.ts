import { dayIndex, type IsoDate } from "@trendsetter/core";

const LONG = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "monday 11 january": written out in full, lowercase. */
export function longDate(date: IsoDate): string {
  const d = dayIndex(date);
  return d === null ? "" : LONG.format(new Date(d * 86_400_000)).replace(",", "").toLowerCase();
}

/** "category: tv series". */
export function categoryText(category: string): string {
  return `category: ${category.toLowerCase()}`;
}
