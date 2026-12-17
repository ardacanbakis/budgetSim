/**
 * Strings for Needs attention (components/attention.tsx): the dashboard card
 * and the notice in the header of every other page, under attention.*.
 * English and Turkish side by side so a key can't exist in one and not the other.
 */
export const en = {
  countN: "{count} to do",
  allClear: "All paid and up to date. Nothing needs you right now.",
  snoozedN: "{count} put off until tomorrow",
  notice: "{count} to do",
  noticeTitle: "Payments or fixes need you: open the dashboard",
  kinds: "What it lists",
  kind_cards: "Card statements, the day before they're due and while they're late",
  kind_bills: "Loan instalments and bills, the day before and while they're late",
  kind_check: "Things that make the numbers wrong (Data check)",
  kind_conversions: "Converted income still to record",
  hideWhenClear: "Leave the dashboard while there's nothing to do",
};

export const tr: typeof en = {
  countN: "{count} iş",
  allClear: "Her şey ödenmiş ve güncel. Şu an seni bekleyen bir şey yok.",
  snoozedN: "{count} tanesi yarına ertelendi",
  notice: "{count} iş",
  noticeTitle: "Ödemeler ya da düzeltmeler seni bekliyor: özeti aç",
  kinds: "Listelenenler",
  kind_cards: "Kart ekstreleri, son ödeme gününden bir gün önce ve geciktikçe",
  kind_bills: "Kredi taksitleri ve faturalar, bir gün önce ve geciktikçe",
  kind_check: "Rakamları bozan şeyler (Veri kontrolü)",
  kind_conversions: "Kaydedilecek çevrilmiş gelirler",
  hideWhenClear: "Yapılacak bir şey yokken özette gösterme",
};
