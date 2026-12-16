/**
 * Strings for the Plan page's card frame (components/plannerCard.tsx) and the
 * Forecast's check against the Timeline, under planCards.* — English and Turkish side by side, so a key can't exist in one
 * and not the other.
 */
export const en = {
  // a card whose content is taller than its size
  showAll: "Show all",
  showLess: "Show less",
  showAllOf: "Show all of {title}",
  showLessOf: "Show less of {title}",
  // the Forecast's next 12 months against the Next 12 months tab beside it (the Timeline)
  seam: "Net over the next 12 months: {forecast} here, {timeline} on the Next 12 months tab.",
  seamAgrees: "Net over the next 12 months: {forecast}, the same as the Next 12 months tab.",
  seamWhy: "The forecast also counts recurring items not laid out yet, and leaves out what's overdue.",
};

export const tr: typeof en = {
  showAll: "Tümünü göster",
  showLess: "Daha az göster",
  showAllOf: "{title}: tümünü göster",
  showLessOf: "{title}: daha az göster",
  seam: "Önümüzdeki 12 ayın neti: burada {forecast}, Önümüzdeki 12 ay sekmesinde {timeline}.",
  seamAgrees: "Önümüzdeki 12 ayın neti: {forecast}, Önümüzdeki 12 ay sekmesiyle aynı.",
  seamWhy: "Tahmin henüz yerleşmemiş tekrarlayan kalemleri de sayar ve gecikenleri dışarıda bırakır.",
};
