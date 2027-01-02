/**
 * Strings for the journal, a tab of the Gadgets page
 * (components/journalTab.tsx), under journal.*. English and Turkish side by
 * side so a key can't exist in one and not the other.
 */
export const en = {
  tabs: "Gadgets sections",
  tabTools: "Tools",
  title: "Journal",
  newEntry: "New entry",
  editEntry: "Edit entry",
  date: "Date",
  dateRequired: "Pick a date.",
  entryTitle: "Title",
  body: "Entry",
  bodyPlaceholder: "What happened today? What's on your mind?",
  bodyRequired: "Write something first.",
  shortcut: "Ctrl/⌘ + Enter saves.",
  search: "Search the journal",
  pinned: "Pinned",
  pin: "Pin to the top",
  unpin: "Unpin",
  more: "Show more",
  less: "Show less",
  empty: "Nothing written yet. Start with today.",
  noMatch: "No entry matches “{query}”.",
  confirmDelete: "Delete the entry “{name}”? This can't be undone.",
  confirmDiscard: "Discard what you've written?",
};

export const tr: typeof en = {
  tabs: "Araçlar bölümleri",
  tabTools: "Araçlar",
  title: "Günlük",
  newEntry: "Yeni kayıt",
  editEntry: "Kaydı düzenle",
  date: "Tarih",
  dateRequired: "Bir tarih seç.",
  entryTitle: "Başlık",
  body: "Yazı",
  bodyPlaceholder: "Bugün neler oldu? Aklında ne var?",
  bodyRequired: "Önce bir şeyler yaz.",
  shortcut: "Ctrl/⌘ + Enter kaydeder.",
  search: "Günlükte ara",
  pinned: "Sabitlenenler",
  pin: "En üste sabitle",
  unpin: "Sabitlemeyi kaldır",
  more: "Devamını göster",
  less: "Daha az göster",
  empty: "Henüz bir şey yazılmadı. Bugünden başla.",
  noMatch: "“{query}” ile eşleşen kayıt yok.",
  confirmDelete: "“{name}” kaydı silinsin mi? Geri alınamaz.",
  confirmDiscard: "Yazdıkların silinsin mi?",
};
