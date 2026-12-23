# persian-birthday
یادآوری تولد دوستان و عزیزان به فارسی
# Persian Birthdays

A minimal, distraction-free plugin that displays and reminds upcoming Jalali (Persian) birthdays at the bottom of the **Persian Calendar** panel, with all entries stored in a plain Markdown file.

## Features

- **Native Persian Calendar Integration:** Automatically attaches to the bottom of the Persian Calendar sidebar panel using its official API.
- **Zero Clutter:** Completely hides itself from the calendar panel whenever no birthdays fall within your reminder window.
- **Plain Markdown Storage:** Stores all birthdays in a clean, human-readable Markdown table (`Birthdays.md` by default) that you can edit either through the plugin UI or directly in your vault.
- **Center-Screen Reminder Popup:** Displays a glassmorphic reminder modal once per day on startup when a birthday is approaching, staying visible until dismissed.
- **Upcoming & Monthly Views:** Browse birthdays sorted by countdown or explore them by Jalali month using a 4×3 month grid.
- **Smart Jalali Date Parsing:** Supports full dates (`YYYY/MM/DD`, `DD/MM/YYYY`) for automatic age calculation as well as yearless dates (`MM/DD`), with Persian, Arabic, and English digits, plus safe handling of Esfand 30 in non-leap years.
- **First-Run Ready:** Automatically creates the Markdown file on first activation and provides live date validation while adding entries.

## Requirements

- The **[Persian Calendar](https://github.com/persian-calendar/obsidian-persian-calendar)** plugin must be installed and enabled.

## Markdown Format

Birthdays are stored in a standard Markdown table inside your configured file (default: `Birthdays.md`):

```markdown
# لیست تولدها

| نام | تاریخ تولد | یادداشت |
| --- | --- | --- |
| سارا محمدی | 1375/09/13 | کتاب دوست داره |
| علی رضایی | 04/22 | همکار |
```

- **With birth year (`1375/09/13`):** Displays the upcoming turning age automatically.
- **Without birth year (`04/22`):** Tracks the birthday without showing an age.
- Separators `/`, `-`, `.`, and spaces are all accepted.

## Usage

- **Ribbon Icon:** Click the cake icon in the left ribbon to view, filter by month, add, edit, or delete birthdays.
- **Command Palette:**
  - `مدیریت و افزودن تولدها` — Open the birthdays manager modal.
  - `باز کردن فایل مارکداون تولدها` — Open the underlying Markdown file directly.
- **Calendar Panel:** Whenever one or more birthdays are within your configured reminder window, they appear cleanly at the bottom of the Persian Calendar panel.

## Settings

- **Markdown File Path:** Set any vault path (e.g., `Birthdays.md` or `Personal/Birthdays.md`); parent folders are created automatically.
- **Reminder Window:** Choose how many days before a birthday reminders appear (1–30 days, default: 7).
- **Startup Popup:** Enable or disable the daily center-screen reminder modal, with a built-in preview button to test its appearance anytime.

## Installation

### Manual Installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest release.
2. Create a folder named `persian-birthdays` inside `<your-vault>/.obsidian/plugins/`.
3. Copy the three files into that folder.
4. Reload plugins in Settings → **Community plugins** and enable **Persian Birthdays**.

### Using BRAT

1. Install the **BRAT** plugin.
2. Open BRAT settings and click **Add Beta plugin**.
3. Enter `https://github.com/saeedghobadi/persian-birthdays` and enable the plugin.

---

<div dir="rtl">

## راهنمای کوتاه فارسی

**Persian Birthdays** یک پلاگین سبک و مینیمال برای مدیریت و یادآوری تولدهای شمسی است که مستقیماً به پایین پنل پلاگین **Persian Calendar** متصل می‌شود.

- **ذخیره‌سازی در مارکداون:** همه تولدها به‌صورت جدول استاندارد در فایل `Birthdays.md` (قابل تغییر در تنظیمات) ذخیره می‌شوند.
- **پنجره یادآوری وسط صفحه:** در بازه یادآوری (پیش‌فرض ۷ روز قبل)، روزی یک‌بار پنجره شیشه‌ای یادآوری نمایش داده می‌شود و با زدن «متوجه شدم» محو می‌گردد.
- **تقویم خلوت:** وقتی تولد نزدیکی نباشد، هیچ باکس اضافه‌ای پایین تقویم نمایش داده نمی‌شود.
- **نمای ماهانه:** از طریق آیکون کیک در نوار کناری می‌توانید لیست تولدها را به تفکیک ۱۲ ماه شمسی یا بر اساس نزدیک‌ترین تولد مشاهده و مدیریت کنید.

</div>

## License

MIT
