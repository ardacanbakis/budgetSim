/**
 * Strings for selling gold for lira (components/sellGoldModal.tsx), under
 * goldSale.* — the coins the kuyumcu takes, the money that lands in a bank
 * account. English and Turkish side by side so a key can't exist in one and
 * not the other.
 */
export const en = {
  button: "Sell for cash",
  title: "Sell gold from {account}",
  hint: "What the dealer took and what they paid. The market price is kept beside it, so Reports shows their cut like any other conversion.",
  to: "Money arrives in",
  sell: "Selling",
  nothing: "This account has no gold to sell.",
  noTarget: "Add a cash account first, so the money has somewhere to land.",
  available: "Holds {amount}",
  held: "{qty} held",
  paid: "Paid ({currency})",
  paidHint: "What the market says, until you type what the dealer actually paid.",
  market: "Market: {amount} for {grams} g",
  cut: "their cut {pct}% · {amount}",
  noPrice: "No price for this today — type what you were paid.",
  perGram: "{amount} a gram",
  gramsOut: "{grams} g of gram gold leaves the account",
  tooMuch: "More than the account holds.",
  fraction: "Coins go whole.",
  description: "Sold {what} for cash",
  descriptionPlain: "Sold gold for cash",
};

export const tr: typeof en = {
  button: "Bozdur",
  title: "{account} hesabından altın bozdur",
  hint: "Kuyumcunun aldığı ve ödediği. Piyasa fiyatı yanında tutulur; Raporlar kesintisini her çevrim gibi gösterir.",
  to: "Paranın geldiği hesap",
  sell: "Bozdurulan",
  nothing: "Bu hesapta bozdurulacak altın yok.",
  noTarget: "Önce bir nakit hesabı ekle ki para bir yere gelsin.",
  available: "Hesapta {amount}",
  held: "{qty} var",
  paid: "Ödenen ({currency})",
  paidHint: "Kuyumcunun gerçekte ödediği yazılana kadar piyasa değeri.",
  market: "Piyasa: {grams} g için {amount}",
  cut: "kesinti %{pct} · {amount}",
  noPrice: "Bugün bunun fiyatı yok — ödenen tutarı yaz.",
  perGram: "gramı {amount}",
  gramsOut: "Hesaptan {grams} g gram altın çıkıyor",
  tooMuch: "Hesapta olandan fazla.",
  fraction: "Sikkeler tam adet bozdurulur.",
  description: "{what} bozduruldu",
  descriptionPlain: "Altın bozduruldu",
};
