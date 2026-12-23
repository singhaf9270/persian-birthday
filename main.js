const {
  Plugin,
  Modal,
  Setting,
  Notice,
  PluginSettingTab,
  TFile,
  normalizePath,
  setIcon
} = require("obsidian");

const DEFAULT_SETTINGS = {
  filePath: "Birthdays.md",
  remindDaysBefore: 7,
  showPopup: true,
  lastNotifiedDate: "",
  welcomed: false
};

const FILE_TEMPLATE = `# لیست تولدها

> تاریخ را به صورت \`سال/ماه/روز\` (مثل \`1375/09/13\`) یا فقط \`ماه/روز\` (مثل \`09/13\`) بنویسید.

| نام | تاریخ تولد | یادداشت |
| --- | --- | --- |
`;

function createIcon(parent, iconName, cls = "pb-icon") {
  const el = parent.createSpan({ cls });
  setIcon(el, iconName);
  return el;
}

function toAsciiDigits(value, pcApi) {
  const base = pcApi ? pcApi.toEnNumber(String(value)) : String(value);
  return base
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}

function escapeCell(text) {
  return String(text || "")
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function parseTableRow(line) {
  let trimmed = line.trim();
  if (!trimmed.includes("|")) return null;
  if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed)) return null;

  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);

  const cells = [];
  let cell = "";
  let escaped = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (escaped) {
      cell += ch;
      escaped = false;
    } else if (ch === "\\") {
      escaped = true;
    } else if (ch === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells;
}

module.exports = class PersianBirthdaysPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.renderToken = 0;
    this.renderTimer = null;
    this.popupTimer = null;
    this.lastDayKey = "";
    this.popupOpen = false;

    this.addSettingTab(new PersianBirthdaysSettingTab(this.app, this));

    this.addRibbonIcon("cake", "تولدها", () => {
      new BirthdaysManagerModal(this.app, this).open();
    });

    this.addCommand({
      id: "manage-birthdays",
      name: "مدیریت و افزودن تولدها",
      callback: () => new BirthdaysManagerModal(this.app, this).open()
    });

    this.addCommand({
      id: "open-birthdays-file",
      name: "باز کردن فایل مارکداون تولدها",
      callback: () => this.openBirthdaysFile()
    });

    this.app.workspace.onLayoutReady(async () => {
      await this.initFirstRun();
      this.scheduleRender(120);
      this.popupTimer = window.setTimeout(() => this.maybeShowDailyPopup(), 900);
    });

    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.scheduleRender(120))
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => this.scheduleRender(120))
    );

    const onVaultChange = (file) => {
      if (this.isBirthdaysFile(file)) this.scheduleRender(150);
    };
    this.registerEvent(this.app.vault.on("modify", onVaultChange));
    this.registerEvent(this.app.vault.on("create", onVaultChange));
    this.registerEvent(this.app.vault.on("delete", onVaultChange));

    this.registerEvent(
      this.app.vault.on("rename", async (file, oldPath) => {
        if (file instanceof TFile && oldPath === this.getFilePath()) {
          this.settings.filePath = file.path;
          await this.saveData(this.settings);
          this.scheduleRender(120);
        }
      })
    );

    this.registerInterval(
      window.setInterval(() => {
        const pcApi = this.getPcApi();
        if (!pcApi) return;
        const { dayKey } = this.getToday(pcApi);
        if (dayKey !== this.lastDayKey) {
          this.scheduleRender(50);
          this.maybeShowDailyPopup();
        }
      }, 60000)
    );
  }

  onunload() {
    if (this.renderTimer) window.clearTimeout(this.renderTimer);
    if (this.popupTimer) window.clearTimeout(this.popupTimer);
    document.querySelectorAll(".pb-widget").forEach((el) => {
      el.remove();
      el.parentElement?.classList.remove("pb-has-birthday-widget");
    });
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.scheduleRender(80);
  }

  async initFirstRun() {
    await this.getOrCreateFile();
    if (!this.settings.welcomed) {
      this.settings.welcomed = true;
      await this.saveData(this.settings);
      new Notice(
        `فایل ${this.getFilePath()} ساخته شد. از آیکون کیک در نوار کناری اولین تولد را ثبت کنید.`,
        6000
      );
    }
  }

  getPcApi() {
    return this.app.plugins?.getPlugin?.("persian-calendar")?.api || null;
  }

  fmtNum(val, pcApi) {
    return pcApi ? pcApi.toFaNumber(String(val)) : String(val);
  }

  getFilePath() {
    let p = (this.settings.filePath || "Birthdays.md").trim();
    if (!p.toLowerCase().endsWith(".md")) p += ".md";
    return normalizePath(p);
  }

  isBirthdaysFile(file) {
    return file instanceof TFile && file.path === this.getFilePath();
  }

  async getOrCreateFile() {
    const filePath = this.getFilePath();
    const existing = this.app.vault.getAbstractFileByPath(filePath);
    if (existing instanceof TFile) return existing;

    const parts = filePath.split("/");
    parts.pop();
    let folder = "";
    for (const part of parts) {
      folder = folder ? `${folder}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(folder)) {
        await this.app.vault.createFolder(folder);
      }
    }
    return await this.app.vault.create(filePath, FILE_TEMPLATE);
  }

  async openBirthdaysFile() {
    const file = await this.getOrCreateFile();
    await this.app.workspace.getLeaf(false).openFile(file);
  }

  parseJalaliDate(raw, pcApi) {
    if (!raw) return null;
    const parts = toAsciiDigits(raw, pcApi)
      .trim()
      .split(/[\/\-.\s]+/)
      .filter(Boolean)
      .map(Number);

    if (parts.some((n) => !Number.isInteger(n))) return null;

    let year = null;
    let month = null;
    let day = null;

    if (parts.length === 3) {
      if (parts[0] >= 1200 && parts[0] <= 1550) {
        [year, month, day] = parts;
      } else if (parts[2] >= 1200 && parts[2] <= 1550) {
        [day, month, year] = parts;
      } else {
        return null;
      }
    } else if (parts.length === 2) {
      [month, day] = parts;
    } else {
      return null;
    }

    if (month < 1 || month > 12) return null;
    const maxDay = month <= 6 ? 31 : 30;
    if (day < 1 || day > maxDay) return null;

    return { year, month, day };
  }

  formatDateInput(year, month, day) {
    const mm = String(month).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    return year ? `${year}/${mm}/${dd}` : `${mm}/${dd}`;
  }

  getToday(pcApi) {
    const g = pcApi.dateToGregorian(new Date());
    const j = pcApi.gregorianToJalali(g.gy, g.gm, g.gd);
    return {
      jToday: j,
      todayUtc: Date.UTC(g.gy, g.gm - 1, g.gd),
      dayKey: `${j.jy}-${j.jm}-${j.jd}`
    };
  }

  resolveJalaliUtc(jy, jm, jd, pcApi) {
    let day = jd;
    if (jm === 12 && jd === 30) {
      try {
        const gTest = pcApi.jalaliToGregorian(jy, 12, 30);
        const back = pcApi.gregorianToJalali(gTest.gy, gTest.gm, gTest.gd);
        if (back.jm !== 12 || back.jd !== 30) day = 29;
      } catch {
        day = 29;
      }
    }
    const g = pcApi.jalaliToGregorian(jy, jm, day);
    return Date.UTC(g.gy, g.gm - 1, g.gd);
  }

  async getBirthdays(pcApi) {
    const file = this.app.vault.getAbstractFileByPath(this.getFilePath());
    const { jToday, todayUtc, dayKey } = this.getToday(pcApi);
    if (!(file instanceof TFile)) {
      return { items: [], jToday, dayKey };
    }

    const content = await this.app.vault.cachedRead(file);
    const lines = content.split(/\r?\n/);
    const items = [];

    for (let i = 0; i < lines.length; i++) {
      const cells = parseTableRow(lines[i]);
      if (!cells || cells.length < 2 || !cells[0]) continue;

      const parsed = this.parseJalaliDate(cells[1], pcApi);
      if (!parsed) continue;

      let targetJy = jToday.jy;
      let targetUtc = this.resolveJalaliUtc(targetJy, parsed.month, parsed.day, pcApi);
      let diffDays = Math.round((targetUtc - todayUtc) / 86400000);

      if (diffDays < 0) {
        targetJy += 1;
        targetUtc = this.resolveJalaliUtc(targetJy, parsed.month, parsed.day, pcApi);
        diffDays = Math.round((targetUtc - todayUtc) / 86400000);
      }

      const turningAge = parsed.year ? targetJy - parsed.year : null;
      const formattedDate = `${this.fmtNum(parsed.day, pcApi)} ${pcApi.jalaliMonthName(parsed.month)}`;

      items.push({
        lineIndex: i,
        rawLine: lines[i],
        name: cells[0],
        year: parsed.year,
        month: parsed.month,
        day: parsed.day,
        note: cells[2] || "",
        diffDays,
        turningAge,
        formattedDate
      });
    }

    items.sort((a, b) => a.diffDays - b.diffDays || a.name.localeCompare(b.name, "fa"));
    return { items, jToday, dayKey };
  }

  buildMarkdownRow({ name, year, month, day, note }) {
    return `| ${escapeCell(name)} | ${this.formatDateInput(year, month, day)} | ${escapeCell(note)} |`;
  }

  async addBirthday(data) {
    const file = await this.getOrCreateFile();
    const row = this.buildMarkdownRow(data);

    await this.app.vault.process(file, (content) => {
      const lines = content.split(/\r?\n/);
      let lastRow = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim().startsWith("|")) lastRow = i;
      }
      if (lastRow !== -1) {
        lines.splice(lastRow + 1, 0, row);
        return lines.join("\n");
      }
      const head = content.trimEnd();
      return `${head ? head + "\n\n" : ""}| نام | تاریخ تولد | یادداشت |\n| --- | --- | --- |\n${row}\n`;
    });
  }

  async updateBirthday(existing, data) {
    const file = await this.getOrCreateFile();
    const row = this.buildMarkdownRow(data);

    await this.app.vault.process(file, (content) => {
      const lines = content.split(/\r?\n/);
      const idx =
        lines[existing.lineIndex] === existing.rawLine
          ? existing.lineIndex
          : lines.indexOf(existing.rawLine);

      if (idx !== -1) lines[idx] = row;
      else lines.push(row);

      return lines.join("\n");
    });
  }

  async deleteBirthday(existing) {
    const file = this.app.vault.getAbstractFileByPath(this.getFilePath());
    if (!(file instanceof TFile)) return;

    await this.app.vault.process(file, (content) => {
      const lines = content.split(/\r?\n/);
      const idx =
        lines[existing.lineIndex] === existing.rawLine
          ? existing.lineIndex
          : lines.indexOf(existing.rawLine);

      if (idx !== -1) lines.splice(idx, 1);
      return lines.join("\n");
    });
  }

  findCalendarContainers() {
    const containers = [];
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.isDeferred) return;
      const el = leaf.view?.containerEl;
      if (!el) return;

      const viewType = (leaf.view?.getViewType?.() || "").toLowerCase();
      const pluginId = leaf.view?.plugin?.manifest?.id;

      const isCalendar =
        pluginId === "persian-calendar" ||
        viewType.includes("persian-calendar") ||
        viewType.includes("persian_calendar") ||
        Boolean(el.querySelector("[class*='persian-calendar']"));

      if (isCalendar) containers.push(el);
    });
    return containers;
  }

  scheduleRender(delay = 100) {
    if (this.renderTimer) window.clearTimeout(this.renderTimer);
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = null;
      this.renderCalendarWidget();
    }, delay);
  }

  async renderCalendarWidget() {
    const token = ++this.renderToken;
    const containers = this.findCalendarContainers();
    if (containers.length === 0) return;

    const removeAll = () => {
      for (const el of containers) {
        el.querySelectorAll(":scope > .pb-widget").forEach((w) => w.remove());
        el.classList.remove("pb-has-birthday-widget");
      }
    };

    const pcApi = this.getPcApi();
    if (!pcApi) {
      removeAll();
      return;
    }

    const { items, dayKey } = await this.getBirthdays(pcApi);
    if (token !== this.renderToken) return;

    this.lastDayKey = dayKey;
    const upcoming = items.filter((b) => b.diffDays <= this.settings.remindDaysBefore);

    if (upcoming.length === 0) {
      removeAll();
      return;
    }

    for (const containerEl of containers) {
      let widget = containerEl.querySelector(":scope > .pb-widget");
      if (!widget) {
        widget = document.createElement("div");
        widget.className = "pb-widget";
        containerEl.appendChild(widget);
      }
      containerEl.classList.add("pb-has-birthday-widget");
      this.fillWidget(widget, upcoming, pcApi);
    }
  }

  fillWidget(widgetEl, upcoming, pcApi) {
    widgetEl.empty();

    const header = widgetEl.createDiv({ cls: "pb-widget-head" });

    const titleBtn = header.createEl("button", {
      cls: "pb-widget-title-btn",
      attr: { "aria-label": "مشاهده همه تولدها" }
    });
    createIcon(titleBtn, "cake", "pb-icon pb-icon-accent");
    titleBtn.createSpan({ cls: "pb-widget-title", text: "تولدهای پیش‌رو" });
    titleBtn.createSpan({
      cls: "pb-count-dot",
      text: this.fmtNum(upcoming.length, pcApi)
    });
    titleBtn.addEventListener("click", () => {
      new BirthdaysManagerModal(this.app, this).open();
    });

    const addBtn = header.createEl("button", {
      cls: "pb-ghost-icon-btn",
      attr: { "aria-label": "افزودن تولد" }
    });
    createIcon(addBtn, "plus", "pb-icon");
    addBtn.addEventListener("click", () => {
      new BirthdayFormModal(this.app, this, null).open();
    });

    const list = widgetEl.createDiv({ cls: "pb-widget-list" });
    for (const item of upcoming) {
      const isToday = item.diffDays === 0;
      const row = list.createDiv({ cls: `pb-row ${isToday ? "is-today" : ""}` });

      if (isToday) {
        row.createSpan({ cls: "pb-today-dot" });
      }

      const info = row.createDiv({ cls: "pb-row-info" });
      const line1 = info.createDiv({ cls: "pb-row-top" });
      line1.createSpan({ cls: "pb-row-name", text: item.name });
      if (item.turningAge > 0) {
        line1.createSpan({
          cls: "pb-row-age",
          text: `${this.fmtNum(item.turningAge, pcApi)} ساله`
        });
      }

      const meta = item.note ? `${item.formattedDate} · ${item.note}` : item.formattedDate;
      info.createDiv({ cls: "pb-row-meta", text: meta });

      const side = row.createDiv({ cls: "pb-row-side" });
      side.createSpan({
        cls: `pb-chip ${isToday ? "is-today" : ""}`,
        text: this.countdownLabel(item.diffDays, pcApi)
      });

      const editBtn = side.createEl("button", {
        cls: "pb-row-edit",
        attr: { "aria-label": "ویرایش" }
      });
      createIcon(editBtn, "pencil", "pb-icon pb-icon-xs");
      editBtn.addEventListener("click", () => {
        new BirthdayFormModal(this.app, this, item).open();
      });
    }
  }

  countdownLabel(diffDays, pcApi, longForm = false) {
    if (diffDays === 0) return "امروز";
    if (diffDays === 1) return "فردا";
    return `${this.fmtNum(diffDays, pcApi)} ${longForm ? "روز مانده" : "روز"}`;
  }

  async maybeShowDailyPopup() {
    if (!this.settings.showPopup || this.popupOpen) return;
    const pcApi = this.getPcApi();
    if (!pcApi) return;

    const { items, jToday, dayKey } = await this.getBirthdays(pcApi);
    if (this.settings.lastNotifiedDate === dayKey) return;

    const upcoming = items.filter((b) => b.diffDays <= this.settings.remindDaysBefore);
    if (upcoming.length === 0) return;

    this.openPopup(upcoming, jToday, pcApi, async () => {
      this.settings.lastNotifiedDate = dayKey;
      await this.saveData(this.settings);
    });
  }

  async openTestPopup() {
    const pcApi = this.getPcApi();
    if (!pcApi) {
      new Notice("پلاگین Persian Calendar فعال نیست.");
      return;
    }

    const { items, jToday } = await this.getBirthdays(pcApi);
    let list = items.filter((b) => b.diffDays <= this.settings.remindDaysBefore);

    if (list.length === 0) {
      list = [
        {
          name: "سارا محمدی",
          diffDays: 0,
          turningAge: 28,
          formattedDate: `${this.fmtNum(jToday.jd, pcApi)} ${pcApi.jalaliMonthName(jToday.jm)}`,
          note: "نمونه پیش‌نمایش یادآوری"
        },
        {
          name: "امیر حسینی",
          diffDays: 3,
          turningAge: 31,
          formattedDate: `${this.fmtNum(Math.min(jToday.jd + 3, 29), pcApi)} ${pcApi.jalaliMonthName(jToday.jm)}`,
          note: "هدیه فراموش نشود"
        }
      ];
    }
    this.openPopup(list, jToday, pcApi, null);
  }

  openPopup(upcoming, jToday, pcApi, onAck) {
    if (this.popupOpen) return;
    this.popupOpen = true;
    new ReminderPopupModal(
      this.app,
      this,
      upcoming,
      jToday,
      pcApi,
      () => {
        this.popupOpen = false;
      },
      onAck
    ).open();
  }
};

// پنجره یادآوری شیشه‌ای وسط صفحه
class ReminderPopupModal extends Modal {
  constructor(app, plugin, upcoming, jToday, pcApi, onClosed, onAck) {
    super(app);
    this.plugin = plugin;
    this.upcoming = upcoming;
    this.jToday = jToday;
    this.pcApi = pcApi;
    this.onClosed = onClosed;
    this.onAck = onAck;
    this.closing = false;
  }

  onOpen() {
    const { contentEl, modalEl, containerEl } = this;
    contentEl.empty();

    containerEl.addClass("pb-popup-wrap");
    modalEl.addClass("pb-popup");

    const bg = containerEl.querySelector(".modal-bg");
    if (bg) {
      bg.addEventListener("click", (e) => e.stopPropagation(), true);
    }

    const hasToday = this.upcoming.some((b) => b.diffDays === 0);
    const todayStr = `${this.plugin.fmtNum(this.jToday.jd, this.pcApi)} ${this.pcApi.jalaliMonthName(this.jToday.jm)} ${this.plugin.fmtNum(this.jToday.jy, this.pcApi)}`;

    const hero = contentEl.createDiv({ cls: "pb-popup-hero" });
    const iconBadge = hero.createDiv({ cls: "pb-popup-badge" });
    createIcon(iconBadge, hasToday ? "sparkles" : "cake", "pb-icon pb-icon-lg");

    hero.createEl("h2", {
      cls: "pb-popup-title",
      text: hasToday ? "امروز تولد داریم" : "تولدهای پیش‌رو"
    });
    hero.createDiv({ cls: "pb-popup-date", text: todayStr });

    const list = contentEl.createDiv({ cls: "pb-popup-list" });
    for (const item of this.upcoming) {
      const isToday = item.diffDays === 0;
      const card = list.createDiv({ cls: `pb-popup-card ${isToday ? "is-today" : ""}` });

      const info = card.createDiv({ cls: "pb-row-info" });
      const top = info.createDiv({ cls: "pb-row-top" });
      top.createSpan({ cls: "pb-popup-name", text: item.name });

      if (item.turningAge > 0) {
        top.createSpan({
          cls: "pb-row-age",
          text: `${this.plugin.fmtNum(item.turningAge, this.pcApi)} ساله`
        });
      }

      const detail = item.note ? `${item.formattedDate} · ${item.note}` : item.formattedDate;
      info.createDiv({ cls: "pb-row-meta", text: detail });

      card.createSpan({
        cls: `pb-chip ${isToday ? "is-today" : ""}`,
        text: this.plugin.countdownLabel(item.diffDays, this.pcApi, true)
      });
    }

    const okBtn = contentEl.createEl("button", { cls: "pb-btn-primary pb-popup-ok" });
    createIcon(okBtn, "check", "pb-icon pb-icon-sm");
    okBtn.createSpan({ text: "متوجه شدم" });
    okBtn.addEventListener("click", () => this.fadeOutAndClose());

    this.scope.register([], "Enter", (e) => {
      e.preventDefault();
      this.fadeOutAndClose();
    });
    this.scope.register([], "Escape", (e) => {
      e.preventDefault();
      this.fadeOutAndClose();
    });

    window.setTimeout(() => okBtn.focus(), 40);
  }

  fadeOutAndClose() {
    if (this.closing) return;
    this.closing = true;
    if (typeof this.onAck === "function") this.onAck();

    this.modalEl.addClass("is-closing");
    this.containerEl.addClass("is-closing");
    window.setTimeout(() => this.close(), 220);
  }

  onClose() {
    this.contentEl.empty();
    if (typeof this.onClosed === "function") this.onClosed();
  }
}

// پنجره مدیریت تولدها (نزدیک‌ترین‌ها + تفکیک ماهانه)
class BirthdaysManagerModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.renderId = 0;
    this.viewMode = "upcoming";
    this.selectedMonth = 0;
  }

  onOpen() {
    this.modalEl.addClass("pb-dialog");
    this.render();
  }

  renderItemRow(parent, item, pcApi) {
    const isToday = item.diffDays === 0;
    const isSoon = item.diffDays <= this.plugin.settings.remindDaysBefore;
    const row = parent.createDiv({ cls: `pb-row pb-row-lg ${isToday ? "is-today" : ""}` });

    if (isToday) {
      row.createSpan({ cls: "pb-today-dot" });
    }

    const info = row.createDiv({ cls: "pb-row-info" });
    const top = info.createDiv({ cls: "pb-row-top" });
    top.createSpan({ cls: "pb-row-name", text: item.name });
    if (item.turningAge > 0) {
      top.createSpan({
        cls: "pb-row-age",
        text: `${this.plugin.fmtNum(item.turningAge, pcApi)} ساله`
      });
    }

    const meta = item.note ? `${item.formattedDate} · ${item.note}` : item.formattedDate;
    info.createDiv({ cls: "pb-row-meta", text: meta });

    const side = row.createDiv({ cls: "pb-row-side" });
    side.createSpan({
      cls: `pb-chip ${isToday ? "is-today" : isSoon ? "" : "is-muted"}`,
      text: this.plugin.countdownLabel(item.diffDays, pcApi)
    });

    const editBtn = side.createEl("button", {
      cls: "pb-row-edit is-visible",
      attr: { "aria-label": "ویرایش" }
    });
    createIcon(editBtn, "pencil", "pb-icon pb-icon-xs");
    editBtn.addEventListener("click", () => {
      new BirthdayFormModal(this.app, this.plugin, item, () => this.render()).open();
    });
  }

  async render() {
    const id = ++this.renderId;
    const pcApi = this.plugin.getPcApi();
    const data = pcApi ? await this.plugin.getBirthdays(pcApi) : null;
    if (id !== this.renderId) return;

    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("pb-modal");

    // هدر
    const head = contentEl.createDiv({ cls: "pb-modal-head" });
    const titleBox = head.createDiv({ cls: "pb-modal-title-wrap" });
    createIcon(titleBox, "cake", "pb-icon pb-icon-accent");
    titleBox.createEl("h3", { text: "تولدها" });

    const actions = head.createDiv({ cls: "pb-actions" });

    const fileBtn = actions.createEl("button", {
      cls: "pb-btn-ghost",
      attr: { "aria-label": "باز کردن فایل مارکداون" }
    });
    createIcon(fileBtn, "file-text", "pb-icon pb-icon-sm");
    fileBtn.createSpan({ text: "فایل" });
    fileBtn.addEventListener("click", async () => {
      await this.plugin.openBirthdaysFile();
      this.close();
    });

    const addBtn = actions.createEl("button", { cls: "pb-btn-primary pb-btn-sm" });
    createIcon(addBtn, "plus", "pb-icon pb-icon-sm");
    addBtn.createSpan({ text: "جدید" });
    addBtn.addEventListener("click", () => {
      new BirthdayFormModal(this.app, this.plugin, null, () => this.render()).open();
    });

    if (!pcApi) {
      contentEl.createDiv({
        cls: "pb-empty",
        text: "ابتدا پلاگین Persian Calendar را نصب و فعال کنید."
      });
      return;
    }

    if (data.items.length === 0) {
      const box = contentEl.createDiv({ cls: "pb-empty" });
      createIcon(box, "cake", "pb-icon pb-icon-empty");
      box.createDiv({ cls: "pb-empty-title", text: "هنوز تولدی ثبت نشده است" });
      box.createDiv({
        cls: "pb-empty-sub",
        text: `با دکمه «جدید» اولین مورد را در ${this.plugin.getFilePath()} ثبت کنید.`
      });
      return;
    }

    // سوییچر سگمنت‌دار مینیمال
    const seg = contentEl.createDiv({ cls: "pb-segmented" });

    const upcomingTab = seg.createEl("button", {
      cls: `pb-seg-btn ${this.viewMode === "upcoming" ? "is-active" : ""}`,
      text: "نزدیک‌ترین‌ها"
    });
    upcomingTab.addEventListener("click", () => {
      if (this.viewMode !== "upcoming") {
        this.viewMode = "upcoming";
        this.render();
      }
    });

    const monthlyTab = seg.createEl("button", {
      cls: `pb-seg-btn ${this.viewMode === "monthly" ? "is-active" : ""}`,
      text: "به تفکیک ماه"
    });
    monthlyTab.addEventListener("click", () => {
      if (this.viewMode !== "monthly") {
        this.viewMode = "monthly";
        this.render();
      }
    });

    if (this.viewMode === "upcoming") {
      const list = contentEl.createDiv({ cls: "pb-scroll-list" });
      for (const item of data.items) {
        this.renderItemRow(list, item, pcApi);
      }
      return;
    }

    // دسته‌بندی ماهانه
    const byMonth = Array.from({ length: 13 }, () => []);
    for (const item of data.items) byMonth[item.month].push(item);
    for (let m = 1; m <= 12; m++) {
      byMonth[m].sort((a, b) => a.day - b.day || a.name.localeCompare(b.name, "fa"));
    }

    const currentMonth = data.jToday.jm;

    // شبکه ۴×۳ کاملاً منظم برای ۱۲ ماه
    const grid = contentEl.createDiv({ cls: "pb-month-grid" });
    for (let m = 1; m <= 12; m++) {
      const count = byMonth[m].length;
      const isActive = this.selectedMonth === m;
      const isCurrent = m === currentMonth;

      const cell = grid.createEl("button", {
        cls: `pb-month-cell ${isActive ? "is-active" : ""} ${count > 0 ? "has-items" : ""} ${isCurrent ? "is-current" : ""}`
      });
      cell.createSpan({ cls: "pb-month-name", text: pcApi.jalaliMonthName(m) });
      if (count > 0) {
        cell.createSpan({
          cls: "pb-month-num",
          text: this.plugin.fmtNum(count, pcApi)
        });
      }

      cell.addEventListener("click", () => {
        this.selectedMonth = this.selectedMonth === m ? 0 : m;
        this.render();
      });
    }

    // نوار وضعیت فیلتر
    if (this.selectedMonth > 0) {
      const bar = contentEl.createDiv({ cls: "pb-filter-bar" });
      bar.createSpan({
        text: `تولدهای ${pcApi.jalaliMonthName(this.selectedMonth)}`
      });
      const resetBtn = bar.createEl("button", {
        cls: "pb-link-btn",
        text: "نمایش همه ماه‌ها"
      });
      resetBtn.addEventListener("click", () => {
        this.selectedMonth = 0;
        this.render();
      });
    }

    const list = contentEl.createDiv({ cls: "pb-scroll-list pb-scroll-short" });

    if (this.selectedMonth === 0) {
      for (let m = 1; m <= 12; m++) {
        if (byMonth[m].length === 0) continue;

        const group = list.createDiv({ cls: "pb-month-group" });
        const heading = group.createDiv({
          cls: `pb-month-header ${m === currentMonth ? "is-current" : ""}`
        });
        heading.createSpan({ text: pcApi.jalaliMonthName(m) });
        heading.createSpan({
          cls: "pb-month-header-meta",
          text: m === currentMonth
            ? `ماه جاری · ${this.plugin.fmtNum(byMonth[m].length, pcApi)}`
            : this.plugin.fmtNum(byMonth[m].length, pcApi)
        });

        for (const item of byMonth[m]) {
          this.renderItemRow(group, item, pcApi);
        }
      }
    } else {
      const monthItems = byMonth[this.selectedMonth];
      if (monthItems.length === 0) {
        list.createDiv({
          cls: "pb-empty pb-empty-compact",
          text: `در ${pcApi.jalaliMonthName(this.selectedMonth)} تولدی ثبت نشده است.`
        });
      } else {
        for (const item of monthItems) {
          this.renderItemRow(list, item, pcApi);
        }
      }
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

// فرم مینیمال افزودن و ویرایش تولد
class BirthdayFormModal extends Modal {
  constructor(app, plugin, existing, onDone = null) {
    super(app);
    this.plugin = plugin;
    this.existing = existing;
    this.onDone = onDone;

    this.name = existing?.name || "";
    this.dateStr = existing
      ? plugin.formatDateInput(existing.year, existing.month, existing.day)
      : "";
    this.note = existing?.note || "";
  }

    onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.classList.add("pb-dialog", "pb-dialog-sm");
    contentEl.empty();
    contentEl.classList.add("pb-modal");

    const head = contentEl.createDiv({ cls: "pb-modal-head" });
    const titleBox = head.createDiv({ cls: "pb-modal-title-wrap" });
    createIcon(titleBox, this.existing ? "pencil" : "cake", "pb-icon pb-icon-accent");
    titleBox.createEl("h3", {
      text: this.existing ? "ویرایش تولد" : "تولد جدید"
    });

    const form = contentEl.createDiv({ cls: "pb-form" });

    // فیلد نام
    const nameField = form.createDiv({ cls: "pb-field" });
    nameField.createEl("label", { cls: "pb-label", text: "نام" });
    const nameInput = nameField.createEl("input", {
      cls: "pb-input",
      type: "text",
      placeholder: "مثلاً سارا محمدی",
      value: this.name
    });
    nameInput.addEventListener("input", () => (this.name = nameInput.value));

    // فیلد تاریخ شمسی
    const dateField = form.createDiv({ cls: "pb-field" });
    dateField.createEl("label", { cls: "pb-label", text: "تاریخ تولد شمسی" });
    const dateInput = dateField.createEl("input", {
      cls: "pb-input pb-input-ltr",
      type: "text",
      placeholder: "1375/09/13 یا 09/13",
      value: this.dateStr
    });
    const preview = dateField.createDiv({ cls: "pb-hint" });

    const updatePreview = () => {
      const pcApi = this.plugin.getPcApi();
      const parsed = this.plugin.parseJalaliDate(this.dateStr, pcApi);
      preview.classList.remove("is-ok", "is-err");

      if (!this.dateStr.trim()) {
        preview.setText("سال/ماه/روز یا فقط ماه/روز");
      } else if (parsed && pcApi) {
        const label = parsed.year
          ? `${this.plugin.fmtNum(parsed.day, pcApi)} ${pcApi.jalaliMonthName(parsed.month)} ${this.plugin.fmtNum(parsed.year, pcApi)}`
          : `${this.plugin.fmtNum(parsed.day, pcApi)} ${pcApi.jalaliMonthName(parsed.month)}`;
        preview.setText(label);
        preview.classList.add("is-ok");
      } else if (parsed) {
        preview.setText("تاریخ معتبر است");
        preview.classList.add("is-ok");
      } else {
        preview.setText("فرمت نامعتبر است (مثال: 1375/09/13 یا 09/13)");
        preview.classList.add("is-err");
      }
    };

    dateInput.addEventListener("input", () => {
      this.dateStr = dateInput.value;
      updatePreview();
    });
    updatePreview();

    // فیلد یادداشت
    const noteField = form.createDiv({ cls: "pb-field" });
    noteField.createEl("label", { cls: "pb-label", text: "یادداشت (اختیاری)" });
    const noteInput = noteField.createEl("input", {
      cls: "pb-input",
      type: "text",
      placeholder: "ایده هدیه، نسبت و...",
      value: this.note
    });
    noteInput.addEventListener("input", () => (this.note = noteInput.value));

    let saving = false;
    const submit = async () => {
      if (saving) return;
      const pcApi = this.plugin.getPcApi();
      const name = this.name.trim();
      const parsed = this.plugin.parseJalaliDate(this.dateStr, pcApi);

      if (!name) {
        new Notice("نام را وارد کنید.");
        nameInput.focus();
        return;
      }
      if (!parsed) {
        new Notice("تاریخ تولد معتبر نیست.");
        dateInput.focus();
        return;
      }

      saving = true;
      try {
        const payload = {
          name,
          year: parsed.year,
          month: parsed.month,
          day: parsed.day,
          note: this.note.trim()
        };

        if (this.existing) {
          await this.plugin.updateBirthday(this.existing, payload);
        } else {
          await this.plugin.addBirthday(payload);
        }

        this.plugin.scheduleRender(60);
        new Notice("ذخیره شد.");
        if (this.onDone) this.onDone();
        this.close();
      } finally {
        saving = false;
      }
    };

    // دکمه‌های پایین فرم
    const footer = contentEl.createDiv({ cls: "pb-form-footer" });

    const saveBtn = footer.createEl("button", {
      cls: "pb-btn-primary",
      text: "ذخیره"
    });
    saveBtn.addEventListener("click", submit);

    if (this.existing) {
      const delBtn = footer.createEl("button", {
        cls: "pb-btn-danger",
        attr: { "aria-label": "حذف" }
      });
      createIcon(delBtn, "trash-2", "pb-icon pb-icon-sm");
      delBtn.createSpan({ text: "حذف" });
      delBtn.addEventListener("click", async () => {
        if (saving) return;
        saving = true;
        try {
          await this.plugin.deleteBirthday(this.existing);
          this.plugin.scheduleRender(60);
          new Notice("حذف شد.");
          if (this.onDone) this.onDone();
          this.close();
        } finally {
          saving = false;
        }
      });
    }

    this.scope.register([], "Enter", (e) => {
      e.preventDefault();
      submit();
    });

    window.setTimeout(() => nameInput.focus(), 30);
  }


  onClose() {
    this.contentEl.empty();
  }
}

// صفحه تنظیمات مینیمال و یکپارچه با ابسیدین
class PersianBirthdaysSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.renderId = 0;
  }

  display() {
    this.render();
  }

  async render() {
    const id = ++this.renderId;
    const pcApi = this.plugin.getPcApi();
    const data = pcApi ? await this.plugin.getBirthdays(pcApi) : null;
    if (id !== this.renderId) return;

    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("pb-settings");

    const total = data ? data.items.length : 0;
    const upcoming = data
      ? data.items.filter((b) => b.diffDays <= this.plugin.settings.remindDaysBefore).length
      : 0;

    // کارت خلاصه وضعیت شیشه‌ای
    const summary = containerEl.createDiv({ cls: "pb-summary" });

    const top = summary.createDiv({ cls: "pb-summary-top" });
    const titleWrap = top.createDiv({ cls: "pb-summary-title" });
    createIcon(titleWrap, "cake", "pb-icon pb-icon-accent");
    titleWrap.createEl("h2", { text: "تولدهای شمسی" });

    const status = top.createDiv({ cls: `pb-status ${pcApi ? "is-ok" : "is-err"}` });
    status.createSpan({ cls: "pb-status-dot" });
    status.createSpan({
      text: pcApi ? "متصل به Persian Calendar" : "Persian Calendar فعال نیست"
    });

    const metrics = summary.createDiv({ cls: "pb-metrics" });
    const m1 = metrics.createDiv({ cls: "pb-metric" });
    m1.createSpan({ cls: "pb-metric-val", text: this.plugin.fmtNum(total, pcApi) });
    m1.createSpan({ cls: "pb-metric-lbl", text: "کل تولدها" });

    const m2 = metrics.createDiv({ cls: "pb-metric" });
    m2.createSpan({ cls: "pb-metric-val", text: this.plugin.fmtNum(upcoming, pcApi) });
    m2.createSpan({ cls: "pb-metric-lbl", text: "در بازه یادآوری" });

    const m3 = metrics.createDiv({ cls: "pb-metric pb-metric-path" });
    m3.createSpan({ cls: "pb-metric-val", text: this.plugin.getFilePath() });
    m3.createSpan({ cls: "pb-metric-lbl", text: "فایل ذخیره" });

    const actions = summary.createDiv({ cls: "pb-actions" });

    const addBtn = actions.createEl("button", { cls: "pb-btn-primary pb-btn-sm" });
    createIcon(addBtn, "plus", "pb-icon pb-icon-sm");
    addBtn.createSpan({ text: "تولد جدید" });
    addBtn.addEventListener("click", () => {
      new BirthdayFormModal(this.app, this.plugin, null, () => this.render()).open();
    });

    const openBtn = actions.createEl("button", { cls: "pb-btn-ghost" });
    createIcon(openBtn, "file-text", "pb-icon pb-icon-sm");
    openBtn.createSpan({ text: "باز کردن فایل" });
    openBtn.addEventListener("click", () => this.plugin.openBirthdaysFile());

    const testBtn = actions.createEl("button", { cls: "pb-btn-ghost" });
    createIcon(testBtn, "bell", "pb-icon pb-icon-sm");
    testBtn.createSpan({ text: "پیش‌نمایش یادآوری" });
    testBtn.addEventListener("click", () => this.plugin.openTestPopup());

    // بخش تنظیمات
    const list = containerEl.createDiv({ cls: "pb-settings-list" });

    let draftPath = this.plugin.settings.filePath;
    const applyPath = async () => {
      const cleaned = draftPath.trim() || "Birthdays.md";
      if (cleaned !== this.plugin.settings.filePath) {
        this.plugin.settings.filePath = cleaned;
        await this.plugin.saveSettings();
        await this.plugin.getOrCreateFile();
        this.render();
      }
    };

    new Setting(list)
      .setName("فایل مارکداون تولدها")
      .setDesc("مسیر ذخیره در ولت (مثلاً Birthdays.md یا Personal/تولدها.md)")
      .addText((t) => {
        t.setPlaceholder("Birthdays.md")
          .setValue(draftPath)
          .onChange((v) => (draftPath = v));
        t.inputEl.dir = "ltr";
        t.inputEl.addEventListener("blur", applyPath);
        t.inputEl.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            t.inputEl.blur();
          }
        });
      });

    const daysSetting = new Setting(list)
      .setName("بازه یادآوری قبل از تولد")
      .setDesc("اگر تولدی در این بازه نباشد، پایین تقویم کاملاً خالی می‌ماند.");

    const daysTag = daysSetting.controlEl.createSpan({
      cls: "pb-slider-tag",
      text: `${this.plugin.fmtNum(this.plugin.settings.remindDaysBefore, pcApi)} روز`
    });

    daysSetting.addSlider((s) =>
      s
        .setLimits(1, 30, 1)
        .setValue(this.plugin.settings.remindDaysBefore)
        .onChange(async (val) => {
          this.plugin.settings.remindDaysBefore = val;
          daysTag.setText(`${this.plugin.fmtNum(val, pcApi)} روز`);
          await this.plugin.saveSettings();
        })
    );

    new Setting(list)
      .setName("پنجره یادآوری وسط صفحه")
      .setDesc("روزی یک‌بار هنگام باز شدن برنامه نمایش داده می‌شود و با «متوجه شدم» محو می‌گردد.")
      .addToggle((tg) =>
        tg.setValue(this.plugin.settings.showPopup).onChange(async (val) => {
          this.plugin.settings.showPopup = val;
          await this.plugin.saveSettings();
        })
      );
  }
}
