/**
 * Strings for Settings → How to use (components/settingsGuide.tsx), under
 * guide.*. English and Turkish side by side, so a key can't exist in one and
 * not the other.
 *
 * Each section is a title and numbered lines ({section}Title, {section}1,
 * {section}2…); GUIDE in the component says how many lines each has. **Text
 * between double asterisks** is a name on screen, drawn in bold: keep those
 * names exactly as the app says them.
 */
export const en = {
  title: "How to use BudgetSim",
  intro: "A short tour: where things live, the few things worth doing each day, and how to arrange the app the way you like it.",
  contents: "On this page",
  backToTop: "Back to the top",

  startTitle: "Your daily check",
  start1: "Open the **Dashboard**. **Needs attention**, at the top, lists what's due or late: a card statement, a loan instalment or a bill, income waiting to be confirmed.",
  start2: "Settle each one right there: **Mark paid** or **Record payment** writes it down. **Not now** puts it off on this device until tomorrow.",
  start3: "On every other page, the red **to do** count in the header says what's still waiting, and opens the dashboard.",
  start4: "Then a glance at your net worth and **Upcoming**: what's due this week and this month.",

  pagesTitle: "Where things live",
  pages1: "**Dashboard**: today at a glance: what needs doing, your net worth, what's coming.",
  pages2: "**Portfolio**: every account and asset, with its balance and history. Its **Debts** view has your loans.",
  pages3: "**Transactions**: everything, planned and done. **Income** and **Bills** hold what repeats, and lay out its future rows.",
  pages4: "**Cards**: each credit card's statements, payments and limit, and **Big purchases** paid in instalments.",
  pages5: "**VICTVS**: your sessions, what's unpaid, and the payouts to expect.",
  pages6: "**Reports**: looking back. **Monthly**, **Spending**, **Net worth** and **Assets**.",
  pages7: "**Plan**: looking ahead. **Next 12 months**, **Debt calendar**, **Forecast**, **Evim sistemi** and **Loan simulator**.",
  pages8: "**Gadgets**: timers, a currency converter, rate alerts and an inflation calculator, plus **Journal & to-dos** for a diary, notes and a to-do list.",
  pages9: "**Quick jump**: press Ctrl K (⌘K on a Mac) and type a few letters of any page or account.",

  moneyTitle: "Recording money",
  money1: "**New transaction** and **New transfer** are at the top of most pages; on a phone, use the + button.",
  money2: "A transaction is planned until the money moves; then mark it done with **✓ Complete**. Balances count what's done; Plan and Upcoming count what's planned too.",
  money3: "Anything that repeats (rent, salary, a subscription) belongs in **Transactions → Income** or **Bills**: set it up once and its future rows appear by themselves.",
  money4: "Moving money between your own accounts, or changing currency, is a **New transfer**, so it isn't counted as spending.",
  money5: "What you buy on a card goes on that card. Paying the card's statement from your bank is **Record payment**, on **Cards**.",

  dashboardTitle: "Arranging the dashboard",
  dashboard1: "The **Classic** style lists its cards in **Settings → Dashboard**: tick the ones you want and move them up or down.",
  dashboard2: "**Calm**, **Terminal**, **Editorial** and **Contrast** share a grid with two layouts: **Desktop** for wide screens, and **Tablet & phone**. Each device uses the one for its width; **This device uses** can pin one.",
  dashboard3: "In **Settings → Dashboard** the layout is drawn, and you edit it right there: drag a card onto another card's place to move it, drag its right edge to make it wider or narrower, and its bottom edge to give it a fixed height.",
  dashboard4: "Click a card to open its panel: its width (from **¼** to **Full** on a wide screen; half or full on a tablet), its height (**Fit** grows with what the card shows; **Short**, **Medium** and **Tall** scroll inside), its place, what it shows, and **Remove from the dashboard**.",
  dashboard5: "**✕** takes a card off; **Add a card**, under the drawing, brings one back. **Edit layout** on the dashboard itself does the same, on the real cards.",
  dashboard6: "**Copy the … layout here** starts one layout from the other; **Reset this layout** goes back to the standard one. Which accounts the dashboard lists is chosen in **Dashboard accounts**, under the layout.",
  dashboard7: "The other pages have **Edit layout** at the top too: move, resize or hide their sections. Each page keeps its own arrangement, on every device; **Reset this page** gives the usual one back.",

  aheadTitle: "Looking ahead: Plan",
  ahead1: "**Next 12 months** lays out everything coming, day by day: planned transactions, card statements and recurring items, with each cash account's balance after them. It opens on today, and **Today** brings you back from any other date. Pick one account at the top to follow just that one.",
  ahead2: "**Lowest point ahead** shows when each account runs lowest. If your lira will run short, it says by when and how much to convert, and **Plan this transfer** fills the transfer in for you.",
  ahead3: "**Forecast** runs your money years ahead: add what-if items, model a weakening lira, and save scenarios to compare. The line under its headline numbers checks its next 12 months against **Next 12 months**, and says why the two can differ.",
  ahead4: "**Evim sistemi** plans a savings-finance purchase; **Loan simulator** works a loan out before you take it.",
  ahead5: "**Debt calendar** shows every loan payment and card statement on its day, and when each debt finishes. A debt you've finished is offered in the **Journal**, with its amount or without; nothing is written unless you press **Add to journal**.",

  backTitle: "Looking back: Reports",
  back1: "**Monthly** is the place to see how a month went: income, spending and what's left, as a chart and a table. It gives the same figures as the dashboard's **Month** card, and **Print monthly report (PDF)** makes a copy.",
  back2: "**Spending** shows your categories over time; **Net worth** and **Assets** show what you own and how it moved.",

  devicesTitle: "Phone and iPad",
  devices1: "An iPad, and any screen narrower than a wide desktop, uses the dashboard's **Tablet & phone** layout.",
  devices2: "On a phone, **Settings → Preferences → Phone layout** picks **Standard** (the same pages, narrower) or **Pocket**, a version made for the phone with its own Home.",
  devices3: "Pocket's Home follows the **Tablet & phone** layout. **Hide amounts** blurs every figure when someone's looking over your shoulder.",

  dataTitle: "Your data",
  data1: "Signed in, everything is saved to your account and is the same on every device. In demo mode it lives only in this browser.",
  data2: "**Settings → Data** has **Download full backup (JSON)** and **Restore from backup**. **Data check** looks for records that don't add up, and **History** shows what changed and when.",
};

export const tr: typeof en = {
  title: "BudgetSim nasıl kullanılır",
  intro: "Kısa bir tur: her şey nerede, her gün yapmaya değer birkaç şey ve uygulamayı istediğin gibi nasıl düzenlersin.",
  contents: "Bu sayfada",
  backToTop: "Başa dön",

  startTitle: "Günlük kontrol",
  start1: "**Özet**'i aç. En üstteki **Dikkat gerektirenler**, vadesi gelen ya da geciken şeyleri listeler: bir kart ekstresi, bir kredi taksiti ya da fatura, onay bekleyen bir gelir.",
  start2: "Her birini orada hallet: **Ödendi** ya da **Ödemeyi kaydet** kaydeder. **Şimdi değil** onu bu cihazda yarına kadar erteler.",
  start3: "Diğer sayfalarda üst çubuktaki kırmızı **iş** sayısı neyin beklediğini söyler ve Özet'i açar.",
  start4: "Sonra net varlığına ve **Yaklaşanlar**'a bir göz at: bu hafta ve bu ay ödenecekler.",

  pagesTitle: "Her şey nerede",
  pages1: "**Özet**: bugün tek bakışta: yapılacaklar, net varlığın, yaklaşanlar.",
  pages2: "**Portföy**: her hesap ve varlık, bakiyesi ve geçmişiyle. **Borçlar** görünümünde kredilerin var.",
  pages3: "**İşlemler**: planlanan ve gerçekleşen her şey. **Gelirler** ve **Faturalar** tekrarlayanları tutar ve gelecekteki satırlarını yerleştirir.",
  pages4: "**Kartlar**: her kredi kartının ekstreleri, ödemeleri ve limiti; taksitle ödenen **Büyük alışverişler**.",
  pages5: "**VICTVS**: seansların, ödenmeyenler ve beklenen ödemeler.",
  pages6: "**Raporlar**: geriye bakış. **Aylık**, **Harcama**, **Varlık** ve **Varlıklar**.",
  pages7: "**Plan**: ileriye bakış. **Önümüzdeki 12 ay**, **Borç takvimi**, **Tahmin**, **Evim sistemi** ve **Kredi simülatörü**.",
  pages8: "**Araçlar**: sayaçlar, döviz çevirici, kur alarmları ve enflasyon hesaplayıcı; bir de günlüğün, notların ve listen için **Günlük ve yapılacaklar**.",
  pages9: "**Hızlı geçiş**: Ctrl K'ye (Mac'te ⌘K) bas ve herhangi bir sayfanın ya da hesabın birkaç harfini yaz.",

  moneyTitle: "Para hareketlerini kaydetmek",
  money1: "**Yeni işlem** ve **Yeni transfer** çoğu sayfanın üstünde; telefonda + düğmesini kullan.",
  money2: "Bir işlem, para hareket edene kadar planlıdır; sonra **✓ Tamamla** ile gerçekleşti olarak işaretle. Bakiyeler gerçekleşenleri sayar; Plan ve Yaklaşanlar planlananları da sayar.",
  money3: "Tekrarlayan her şey (kira, maaş, bir abonelik) **İşlemler → Gelirler** ya da **Faturalar**'a girer: bir kez kur, gelecekteki satırları kendiliğinden gelir.",
  money4: "Kendi hesapların arasında para taşımak ya da döviz bozdurmak bir **Yeni transfer**'dir; böylece harcama sayılmaz.",
  money5: "Kartla aldığın şey o karta yazılır. Kartın ekstresini bankandan ödemek ise **Kartlar**'daki **Ödeme kaydet**'tir.",

  dashboardTitle: "Özeti düzenlemek",
  dashboard1: "**Klasik** stil kartlarını **Ayarlar → Özet**'te listeler: istediklerini işaretle, yukarı ya da aşağı taşı.",
  dashboard2: "**Sakin**, **Terminal**, **Editoryal** ve **Kontrast** iki düzenli bir ızgarayı paylaşır: geniş ekranlar için **Masaüstü** ve **Tablet ve telefon**. Her cihaz genişliğine uyanı kullanır; **Bu cihazın düzeni** birini sabitleyebilir.",
  dashboard3: "**Ayarlar → Özet**'te düzen çizilmiş olarak durur ve onu orada düzenlersin: bir kartı taşımak için başka bir kartın yerine sürükle, genişletmek ya da daraltmak için sağ kenarını, sabit bir yükseklik vermek için alt kenarını sürükle.",
  dashboard4: "Bir karta tıklayınca paneli açılır: genişliği (geniş ekranda **¼**'ten **Tam**'a; tablette yarım ya da tam), yüksekliği (**Sığdır** kartın gösterdiği kadar uzar; **Kısa**, **Orta** ve **Uzun** içinde kayar), yeri, ne gösterdiği ve **Özetten kaldır**.",
  dashboard5: "**✕** bir kartı kaldırır; çizimin altındaki **Kart ekle** geri getirir. Özetin kendisindeki **Düzeni düzenle** de aynısını gerçek kartlar üzerinde yapar.",
  dashboard6: "**… düzenini buraya kopyala** bir düzeni diğerinden başlatır; **Bu düzeni sıfırla** standart düzene döner. Özetin hangi hesapları listeleyeceği, düzenin altındaki **Özetteki hesaplar**'da seçilir.",
  dashboard7: "Diğer sayfaların üstünde de **Düzeni düzenle** vardır: bölümlerini taşı, boyutlandır ya da gizle. Her sayfa kendi düzenini her cihazda korur; **Bu sayfayı sıfırla** alışılmış düzeni geri getirir.",

  aheadTitle: "İleriye bakış: Plan",
  ahead1: "**Önümüzdeki 12 ay** gelecek her şeyi gün gün dizer: planlanan işlemler, kart ekstreleri ve tekrarlayan kalemler, her nakit hesabın ardından kalan bakiyesiyle. Bugünde açılır; başka bir tarihteyken **Bugün** seni geri getirir. Yalnızca birini izlemek için üstten bir hesap seç.",
  ahead2: "**Önümüzdeki en düşük nokta** her hesabın en çok ne zaman düştüğünü gösterir. Liran yetmeyecekse ne zamana kadar ve ne kadar bozdurman gerektiğini söyler; **Bu transferi planla** transferi senin için doldurur.",
  ahead3: "**Tahmin** paranı yıllar ilerisine taşır: \"ya olursa\" kalemleri ekle, değer kaybeden bir lirayı modelle, karşılaştırmak için senaryolar kaydet. Başlık rakamlarının altındaki satır, önümüzdeki 12 ayını **Önümüzdeki 12 ay** ile karşılaştırır ve ikisinin neden farklı olabileceğini söyler.",
  ahead4: "**Evim sistemi** tasarruf finansmanıyla bir alımı planlar; **Kredi simülatörü** bir krediyi almadan önce hesaplar.",
  ahead5: "**Borç takvimi** her kredi ödemesini ve kart ekstresini kendi gününde, her borcun ne zaman bittiğini de gösterir. Bitirdiğin bir borç **Günlük**'te önerilir, tutarıyla ya da tutarsız; **Günlüğe ekle** demedikçe hiçbir şey yazılmaz.",

  backTitle: "Geriye bakış: Raporlar",
  back1: "**Aylık**, bir ayın nasıl geçtiğini görme yeridir: gelir, harcama ve kalan, grafik ve tablo olarak. Özetteki **Ay** kartıyla aynı rakamları verir; **Aylık raporu yazdır (PDF)** bir kopyasını çıkarır.",
  back2: "**Harcama** kategorilerini zaman içinde gösterir; **Varlık** ve **Varlıklar** neye sahip olduğunu ve nasıl değiştiğini gösterir.",

  devicesTitle: "Telefon ve iPad",
  devices1: "iPad ve geniş bir masaüstünden dar her ekran, özetin **Tablet ve telefon** düzenini kullanır.",
  devices2: "Telefonda **Ayarlar → Tercihler → Telefon yerleşimi**, **Standart** (aynı sayfalar, daha dar) ya da kendi Ana sayfası olan, telefon için yapılmış **Cep** sürümünü seçer.",
  devices3: "Cep'in Ana sayfası **Tablet ve telefon** düzenini izler. **Tutarları gizle**, biri omzunun üstünden bakarken tüm rakamları bulanıklaştırır.",

  dataTitle: "Verilerin",
  data1: "Giriş yaptığında her şey hesabına kaydedilir ve her cihazda aynıdır. Demo modunda yalnızca bu tarayıcıda durur.",
  data2: "**Ayarlar → Veri**'de **Tam yedek indir (JSON)** ve **Yedekten geri yükle** var. **Veri kontrolü** tutmayan kayıtları arar; **Geçmiş** neyin ne zaman değiştiğini gösterir.",
};
