/**
 * Strings for Reports → Assets (components/assetsTab.tsx), under assets.* —
 * English and Turkish side by side, so a key can't exist in one and not the
 * other.
 */
export const en = {
  title: "Assets over time",
  intro:
    "Each asset month by month: how much of it you held, what a unit was worth, and what that came to. A month's change splits in two — what you put in or took out, and what the price did to what you were already holding.",
  window: "Window",
  months: "{count} months",
  mode: "Show",
  modeValue: "Value",
  modeAmount: "Amount held",
  total: "All assets",
  chartValue: "What they were worth ({currency})",
  chartAmount: "How much you held",
  summary: "The last {count} months ({currency})",
  asset: "Asset",
  held: "Held",
  value: "Value",
  change: "Change",
  moneyIn: "You put in / took out",
  priceMove: "Price move",
  unitPrice: "Unit price",
  month: "Month",
  vs: "vs {quote}",
  detail: "{asset}, month by month",
  pickAsset: "Asset",
  estimated: "Estimated",
  estimatedNote:
    "Months marked {mark} are before the rates on record reach: the earliest rate known stands in, so the amount held is right and the value is indicative. Gold has no public history source here — its past comes from your own monthly snapshots.",
  noRate: "No rate",
  noRateNote: "{asset} has no rate on record, so only the amount held is shown.",
  empty: "No assets to chart yet. Add an account with money in it, and a month of history will build up on its own.",
  netWorthLink: "Net worth over time",
};

export const tr: typeof en = {
  title: "Varlıklar zaman içinde",
  intro:
    "Her varlık ay ay: elinde ne kadar vardı, birimi ne ediyordu, toplamı ne oldu. Bir ayın değişimi ikiye ayrılır — koyduğun ya da çektiğin, ve zaten elindekinde fiyatın yaptığı.",
  window: "Aralık",
  months: "{count} ay",
  mode: "Göster",
  modeValue: "Değer",
  modeAmount: "Elindeki miktar",
  total: "Tüm varlıklar",
  chartValue: "Ne ediyordu ({currency})",
  chartAmount: "Elinde ne kadar vardı",
  summary: "Son {count} ay ({currency})",
  asset: "Varlık",
  held: "Elindeki",
  value: "Değer",
  change: "Değişim",
  moneyIn: "Koyduğun / çektiğin",
  priceMove: "Fiyat hareketi",
  unitPrice: "Birim fiyat",
  month: "Ay",
  vs: "{quote} karşısında",
  detail: "{asset}, ay ay",
  pickAsset: "Varlık",
  estimated: "Tahmini",
  estimatedNote:
    "{mark} işaretli aylar kayıttaki kurların gerisinde kalıyor: bilinen en eski kur devreye giriyor, yani elindeki miktar doğru, değer yaklaşık. Altının burada herkese açık bir geçmiş kaynağı yok — geçmişi kendi aylık anlık görüntülerinden geliyor.",
  noRate: "Kur yok",
  noRateNote: "{asset} için kayıtta kur yok, bu yüzden yalnızca elindeki miktar gösteriliyor.",
  empty: "Henüz çizilecek varlık yok. İçinde para olan bir hesap ekle; bir aylık geçmiş kendiliğinden birikir.",
  netWorthLink: "Zaman içinde toplam varlık",
};
