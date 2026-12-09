import {
  ACTIVITY_FACTORS,
  DEFAULT_GOAL_PERCENT,
  GOAL_MODES,
  SEED_PRODUCTS,
  calculateBmr,
  calculateCaloriePlan,
  calculateMacros,
  createDaySnapshot,
  defaultAppSettings,
  deriveDailyTarget,
  effectiveMaintenanceKcal,
  goalStatus,
  parseLocalizedNumber,
  snapshotForProduct,
  summarizePreviousSevenDays,
  targetDifference,
  totalMacros,
  validateBackup,
} from "./core.mjs";
import { appLocale, formatNumericValue, translate, translateCount, translatedSeedNote } from "./i18n.mjs";

const DB_NAME = "kbzhv-local-tracker";
const DB_VERSION = 2;
const root = document.getElementById("main-content");
const navRoot = document.getElementById("bottom-nav");
const modalRoot = document.getElementById("modal-root");
const toastRoot = document.getElementById("toast");

const state = {
  db: null,
  view: "today",
  selectedDate: localDateKey(),
  language: "uk",
  products: [],
  entries: [],
  daySnapshots: [],
  settings: defaultAppSettings(),
  productQuery: "",
  historyLimit: 60,
  entryDraft: null,
  confirmation: null,
  offlineReady: false,
  toastTimer: null,
  manualMaintenanceTimer: null,
  loadError: "",
};

const t = (key, values) => translate(state.language, key, values);
const numberLocale = () => appLocale(state.language);

function formatNumber(value, options = {}) {
  return formatNumericValue(value, state.language, options);
}

function formatDate(key, short = false) {
  const options = short
    ? { day: "numeric", month: "short", year: "numeric" }
    : { day: "numeric", month: "long", year: "numeric" };
  return new Intl.DateTimeFormat(numberLocale(), options).format(dateFromKey(key));
}

function dateFieldLabel(key) {
  return new Intl.DateTimeFormat(numberLocale(), { day: "numeric", month: "short", year: "numeric" }).format(dateFromKey(key));
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromKey(key) {
  const [year, month, day] = String(key).split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

function readableDate(key, short = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key))) return String(key || "");
  return formatDate(key, short);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function escapeText(key, values) {
  return escapeHtml(t(key, values));
}

function icon(name, size = 20) {
  const paths = {
    today: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
    products: '<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="7" cy="5" r="1"/><circle cx="7" cy="12" r="1"/><circle cx="7" cy="19" r="1"/>',
    history: '<path d="M4 18V6M4 18h16M8 15v-4M12 15V8M16 15v-6"/>',
    settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
    delete: '<path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/>',
    close: '<path d="m18 6-12 12M6 6l12 12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  };
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ""}</svg>`;
}

function makeId(prefix = "id") {
  return `${prefix}-${crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error(t("error.database")));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error(t("error.cannotSave")));
    transaction.onabort = () => reject(transaction.error || new Error(t("error.saveCancelled")));
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error(t("error.indexedDbUnsupported")));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("products")) {
        const products = db.createObjectStore("products", { keyPath: "id" });
        products.createIndex("name", "name", { unique: false });
      }
      if (!db.objectStoreNames.contains("entries")) {
        const entries = db.createObjectStore("entries", { keyPath: "id" });
        entries.createIndex("date", "date", { unique: false });
        entries.createIndex("productId", "productId", { unique: false });
      }
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
      if (!db.objectStoreNames.contains("daySnapshots")) db.createObjectStore("daySnapshots", { keyPath: "date" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error(t("error.openDatabase")));
  });
}

async function dbGet(storeName, key) {
  const tx = state.db.transaction(storeName, "readonly");
  const done = transactionDone(tx);
  const result = await requestValue(tx.objectStore(storeName).get(key));
  await done;
  return result;
}

async function dbGetAll(storeName) {
  const tx = state.db.transaction(storeName, "readonly");
  const done = transactionDone(tx);
  const result = await requestValue(tx.objectStore(storeName).getAll());
  await done;
  return result;
}

async function dbPut(storeName, value) {
  const tx = state.db.transaction(storeName, "readwrite");
  const done = transactionDone(tx);
  tx.objectStore(storeName).put(value);
  await done;
}

async function dbDelete(storeName, key) {
  const tx = state.db.transaction(storeName, "readwrite");
  const done = transactionDone(tx);
  tx.objectStore(storeName).delete(key);
  await done;
}

async function dbEntriesForProduct(productId) {
  const tx = state.db.transaction("entries", "readonly");
  const done = transactionDone(tx);
  const result = await requestValue(tx.objectStore("entries").index("productId").getAll(productId));
  await done;
  return result;
}

async function initializeStorage() {
  state.db = await openDatabase();
  const settings = await dbGet("settings", "app");
  if (!settings) {
    const tx = state.db.transaction(["products", "settings"], "readwrite");
    const done = transactionDone(tx);
    const productStore = tx.objectStore("products");
    for (const product of SEED_PRODUCTS) productStore.put({ ...product });
    tx.objectStore("settings").put({ key: "app", ...defaultAppSettings(), initialized: true });
    await done;
  }
  await refreshData();
}

async function refreshData() {
  const [products, entries, daySnapshots, storedSettings] = await Promise.all([
    dbGetAll("products"),
    dbGetAll("entries"),
    dbGetAll("daySnapshots"),
    dbGet("settings", "app"),
  ]);
  const settings = normalizeSettings(storedSettings);
  if (storedSettings && (storedSettings.targetKcal !== settings.targetKcal || storedSettings.calculatedTargetKcal !== settings.calculatedTargetKcal)) {
    await dbPut("settings", { ...settings, key: "app", initialized: true });
  }
  const snapshotsByDate = new Map(daySnapshots.map((snapshot) => [snapshot.date, snapshot]));
  const missingDates = [...new Set(entries.map((entry) => entry.date))].filter((date) => !snapshotsByDate.has(date));
  if (missingDates.length) {
    const tx = state.db.transaction("daySnapshots", "readwrite");
    const done = transactionDone(tx);
    const store = tx.objectStore("daySnapshots");
    for (const date of missingDates) {
      const snapshot = createDaySnapshot(date, settings);
      snapshotsByDate.set(date, snapshot);
      store.put(snapshot);
    }
    await done;
  }
  state.products = products.sort((a, b) => a.name.localeCompare(b.name, "uk"));
  state.entries = entries.sort((a, b) => a.createdAt - b.createdAt);
  state.daySnapshots = [...snapshotsByDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  state.settings = settings;
  state.language = state.settings.language;
  render();
}

function normalizeSettings(stored = {}) {
  const defaults = defaultAppSettings();
  const goalPercent = Number.isInteger(stored.goalPercent) && stored.goalPercent >= 5 && stored.goalPercent <= 20
    ? stored.goalPercent
    : defaults.goalPercent;
  const settings = {
    ...defaults,
    ...stored,
    language: stored.language === "en" ? "en" : "uk",
    mode: GOAL_MODES.includes(stored.mode) ? stored.mode : defaults.mode,
    goalPercent,
    manualMaintenanceKcal: stored.manualMaintenanceKcal ?? null,
    calculatedMaintenanceKcal: stored.calculatedMaintenanceKcal ?? null,
    calculatedTargetKcal: stored.calculatedTargetKcal ?? null,
    calculator: { ...defaults.calculator, ...(stored.calculator || {}) },
  };
  const plan = calculateCaloriePlan(settings.calculator, settings);
  const currentTarget = derivedTargetFor(settings, plan);
  return {
    ...settings,
    calculatedMaintenanceKcal: plan?.calculatedMaintenanceKcal ?? settings.calculatedMaintenanceKcal,
    targetKcal: currentTarget,
    calculatedTargetKcal: currentTarget,
  };
}

function derivedTargetFor(settings, existingPlan = null) {
  const plan = existingPlan || calculateCaloriePlan(settings.calculator, settings);
  return plan?.calculatedTargetKcal ?? deriveDailyTarget(settings.calculator, settings);
}

function entriesOn(date) {
  return state.entries.filter((entry) => entry.date === date).sort((a, b) => a.createdAt - b.createdAt);
}

function totalsFor(date) {
  return totalMacros(entriesOn(date));
}

function daySnapshotFor(date) {
  return state.daySnapshots.find((snapshot) => snapshot.date === date) || null;
}

function renderNav() {
  const items = [
    ["today", "today", "nav.today"],
    ["products", "products", "nav.products"],
    ["history", "history", "nav.history"],
    ["settings", "settings", "nav.settings"],
  ];
  navRoot.setAttribute("aria-label", t("nav.label"));
  navRoot.innerHTML = items.map(([view, iconName, labelKey]) => `
    <button class="nav-button ${state.view === view ? "active" : ""}" type="button" data-view="${view}" aria-current="${state.view === view ? "page" : "false"}">
      <span class="nav-icon">${icon(iconName, 20)}</span><span>${escapeText(labelKey)}</span>
    </button>`).join("");
}

function render() {
  document.documentElement.lang = state.language;
  document.title = t("app.documentTitle");
  if (state.loadError) {
    root.innerHTML = `<section class="screen"><div class="error-card"><strong>${escapeText("error.startupTitle")}</strong><p>${escapeHtml(state.loadError)}</p><p>${escapeText("error.startupBody")}</p></div></section>`;
    renderNav();
    return;
  }
  const view = {
    today: renderToday,
    products: renderProducts,
    history: renderHistory,
    settings: renderSettings,
  }[state.view] || renderToday;
  root.innerHTML = view();
  renderNav();
}

function renderToday() {
  const entries = entriesOn(state.selectedDate);
  const totals = totalMacros(entries);
  const kcalText = formatNumber(totals.kcal);
  const kcalDigits = (kcalText.match(/\d/g) || []).length;
  const kcalFontSize = Math.max(32, 68 - Math.max(0, kcalDigits - 3) * 8);
  const dayPlan = daySnapshotFor(state.selectedDate) || createDaySnapshot(state.selectedDate, state.settings);
  const target = entries.length ? dayPlan.targetKcal : state.settings.targetKcal;
  const difference = targetDifference(totals.kcal, target);
  const sign = goalStatus(totals.kcal, dayPlan, entries.length > 0);
  const progress = target && target > 0 ? Math.min(100, Math.max(0, totals.kcal / target * 100)) : 0;
  const diffText = difference === null ? t("today.targetDisabled") : difference === 0 ? t("today.targetReached") : difference > 0 ? t("today.aboveTarget", { value: formatNumber(difference) }) : t("today.remaining", { value: formatNumber(Math.abs(difference)) });

  const dayTitle = state.selectedDate === localDateKey() ? t("today.title") : readableDate(state.selectedDate);
  return `<section class="screen">
    <header class="screen-header">
      <div><h1>${escapeHtml(dayTitle)}</h1></div>
    </header>
    <div class="date-switcher" role="group" aria-label="${escapeText("aria.datePicker")}">
      <button class="icon-button" type="button" data-action="date-step" data-step="-1" aria-label="${escapeText("aria.previousDay")}">${icon("left")}</button>
      ${renderDateField("selected-date", state.selectedDate, "aria.datePicker")}
      <button class="icon-button" type="button" data-action="date-step" data-step="1" aria-label="${escapeText("aria.nextDay")}">${icon("right")}</button>
      <button class="quiet-button" type="button" data-action="go-today">${escapeText("aria.goToday")}</button>
    </div>
    <div class="calorie-card">
      <div class="calorie-top">
        <div><div class="metric-label">${escapeText("today.calories")}</div><div class="calorie-value" style="--kcal-size:${kcalFontSize}px"><strong>${kcalText}</strong><span>${escapeText("unit.kcal")}</span></div></div>
        ${statusIndicator(sign, entries.length ? "aria.dailyStatus" : "aria.noEntries")}
      </div>
      ${target !== null ? `<div class="progress-track" role="progressbar" aria-label="${escapeText("today.targetLabel", { value: formatNumber(target) })}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${formatNumber(progress)}"><div class="progress-fill" style="width:${progress}%"></div></div>
        <div class="calorie-foot info-message"><span>${escapeText("today.targetLabel", { value: formatNumber(target) })}</span><span>${escapeHtml(diffText)}</span></div>` : `<div class="calorie-foot target-action-row info-message"><span>${escapeHtml(diffText)}</span><button class="text-button" type="button" data-view="settings">${escapeText("today.enableTarget")}</button></div>`}
      <div class="macro-grid" aria-label="${escapeText("aria.macroSummary")}">
        ${macroCard("macro.protein", totals.protein)}${macroCard("macro.fat", totals.fat)}${macroCard("macro.carbs", totals.carbs)}
      </div>
    </div>
    <div class="section-heading"><h2>${escapeText("today.entryHeading")}</h2><span class="muted tiny">${escapeHtml(translateCount(state.language, "today.entryCount", entries.length))}</span></div>
    ${entries.length ? `<div class="entry-list">${entries.map((entry) => renderEntryCard(entry)).join("")}</div>` : `<div class="empty-state"><strong>${escapeText("today.emptyTitle")}</strong><span>${escapeText("today.emptyBody")}</span></div>`}
    <button class="sticky-add" type="button" data-action="add-entry" aria-label="${escapeText("aria.addProduct")}">${icon("plus", 24)}</button>
  </section>`;
}

function macroCard(labelKey, value) {
  return `<div class="macro-card"><span>${escapeText(labelKey)}</span><strong>${value === null ? "?" : formatNumber(value)} <small>${escapeText("unit.grams")}</small></strong></div>`;
}

function macroTriplet(protein, fat, carbs, { exact = false, includeUnit = true } = {}) {
  const grams = includeUnit ? ` ${escapeText("unit.grams")}` : "";
  const options = { exact };
  return `${escapeText("macro.proteinShort")} ${formatNumber(protein, options)}${grams} · ${escapeText("macro.fatShort")} ${formatNumber(fat, options)}${grams} · ${escapeText("macro.carbsShort")} ${formatNumber(carbs, options)}${grams}`;
}

function statusIndicator(sign, ariaLabelKey) {
  const symbol = sign === "-" ? "−" : sign;
  const stateName = sign === "+" ? "plus" : sign === "-" ? "minus" : "unknown";
  return `<span class="status-pill" data-status="${stateName}" aria-label="${escapeText(ariaLabelKey)}">${symbol}</span>`;
}

function renderDateField(id, date, labelKey) {
  return `<div class="date-field"><span class="date-field-label" aria-hidden="true">${escapeHtml(dateFieldLabel(date))}</span><input id="${id}" type="date" value="${escapeHtml(date)}" aria-label="${escapeText(labelKey)}" /></div>`;
}

function renderEntryCard(entry) {
  const macros = calculateMacros(entry.snapshot, entry.grams);
  return `<article class="entry-card">
    <div>
      <div class="entry-title">${escapeHtml(entry.snapshot.name)}</div>
      <div class="entry-subtitle">${formatNumber(entry.grams, { exact: true })} ${escapeText("unit.grams")}</div>
      <div class="entry-macros">${macroTriplet(macros.protein, macros.fat, macros.carbs)}</div>
    </div>
    <div><div class="entry-calories">${formatNumber(macros.kcal)} ${escapeText("unit.kcal")}</div>
      <div class="entry-actions">
        <button class="mini-action" type="button" data-action="edit-entry" data-id="${escapeHtml(entry.id)}" aria-label="${escapeText("form.editEntryAria")}">${icon("edit", 17)}</button>
        <button class="mini-action" type="button" data-action="delete-entry" data-id="${escapeHtml(entry.id)}" aria-label="${escapeText("form.deleteEntryAria")}">${icon("delete", 17)}</button>
      </div>
    </div>
  </article>`;
}

function renderProducts() {
  const products = filterProducts(state.productQuery);
  return `<section class="screen">
    <header class="screen-header"><div><h1>${escapeText("products.title")}</h1></div><button class="primary-button" type="button" data-action="new-product">${icon("plus", 17)} ${escapeText("products.add")}</button></header>
    <input class="search-field" id="product-search" type="search" aria-label="${escapeText("aria.productSearch")}" placeholder="${escapeText("products.search")}" value="${escapeHtml(state.productQuery)}" autocomplete="off" />
    <div id="product-list" class="product-list">${renderProductCards(products)}</div>
    <p class="muted tiny">${escapeText("products.per100Hint")}</p>
  </section>`;
}

function filterProducts(query) {
  const normalized = String(query || "").trim().toLocaleLowerCase(numberLocale());
  if (!normalized) return state.products;
  return state.products.filter((product) => `${product.name} ${product.sourceNote || ""}`.toLocaleLowerCase(numberLocale()).includes(normalized));
}

function renderProductCards(products) {
  if (!products.length) return `<div class="empty-state"><strong>${escapeText(state.products.length ? "products.notFound" : "products.empty")}</strong><span>${escapeText(state.products.length ? "products.trySearch" : "products.addFirst")}</span></div>`;
  return products.map((product) => `<article class="product-card">
    <div><h3>${escapeHtml(product.name)}</h3><div class="product-meta">${macroTriplet(product.proteinPer100, product.fatPer100, product.carbsPer100, { exact: true })} / 100 ${escapeText("unit.grams")}</div>${product.sourceNote ? `<div class="product-note">${escapeHtml(translatedSeedNote(state.language, product.sourceNote))}</div>` : ""}</div>
    <div><div class="product-energy">${formatNumber(product.kcalPer100, { exact: true })} ${escapeText("unit.kcal")}</div><div class="entry-actions">
      <button class="mini-action" type="button" data-action="edit-product" data-id="${escapeHtml(product.id)}" aria-label="${escapeText("products.edit")}">${icon("edit", 17)}</button>
      <button class="mini-action" type="button" data-action="delete-product" data-id="${escapeHtml(product.id)}" aria-label="${escapeText("products.delete")}">${icon("delete", 17)}</button>
    </div></div>
  </article>`).join("");
}

function renderHistory() {
  const grouped = new Map();
  for (const entry of state.entries) {
    if (!grouped.has(entry.date)) grouped.set(entry.date, []);
    grouped.get(entry.date).push(entry);
  }
  const days = [...grouped.entries()].map(([date, entries]) => ({ date, entries, totals: totalMacros(entries) })).sort((a, b) => b.date.localeCompare(a.date));
  const visible = days.slice(0, state.historyLimit);
  const week = summarizePreviousSevenDays(state.entries, localDateKey(), state.settings);
  const weekCard = renderWeeklyCard(week);
  return `<section class="screen">
    <header class="screen-header"><div><h1>${escapeText("history.title")}</h1></div><span class="muted tiny">${escapeHtml(translateCount(state.language, "history.days", days.length))}</span></header>
    <div class="date-switcher history-date-switcher" role="group" aria-label="${escapeText("aria.datePicker")}">${renderDateField("history-date", state.selectedDate, "aria.historyDate")}<button class="quiet-button" type="button" data-action="history-open-date">${escapeText("history.open")}</button></div>
    ${weekCard}
    ${visible.length ? `<div class="history-list">${visible.map((day) => {
      const dayPlan = daySnapshotFor(day.date) || createDaySnapshot(day.date, state.settings);
      const sign = goalStatus(day.totals.kcal, dayPlan, true);
      const difference = targetDifference(day.totals.kcal, dayPlan.targetKcal);
      const delta = difference === null ? t("history.noTarget") : difference === 0 ? t("history.atTarget") : difference > 0 ? t("history.aboveTarget", { value: `${formatNumber(difference)} ${t("unit.kcal")}` }) : t("history.belowTarget", { value: `${formatNumber(Math.abs(difference))} ${t("unit.kcal")}` });
      return `<button class="history-card ${day.date === state.selectedDate ? "selected" : ""}" type="button" data-action="open-history-day" data-date="${escapeHtml(day.date)}">
        <div><div class="history-date">${escapeHtml(readableDate(day.date, true))}</div><div class="history-detail">${macroTriplet(day.totals.protein, day.totals.fat, day.totals.carbs, { includeUnit: false })} · ${escapeHtml(delta)}</div></div>
        <div class="history-kcal">${formatNumber(day.totals.kcal)} ${escapeText("unit.kcal")}</div>${statusIndicator(sign, sign === "?" ? "aria.noEntries" : "aria.dailyStatus")}
      </button>`;
    }).join("")}</div>${days.length > visible.length ? `<button class="secondary-button full" type="button" data-action="history-more">${escapeText("history.showMore")}</button>` : ""}` : `<div class="empty-state"><strong>${escapeText("history.emptyTitle")}</strong><span>${escapeText("history.emptyBody")}</span></div>`}
  </section>`;
}

function renderWeeklyCard(week) {
  const values = week.averages;
  const unavailable = !values;
  const statusKey = `weekly.status.${week.status}`;
  return `<section class="weekly-card" aria-label="${escapeText("weekly.title")}">
    <div class="calorie-top">
      <div><h2>${escapeText("weekly.title")}</h2><div class="calorie-value" style="--kcal-size:42px"><strong>${unavailable ? "???" : formatNumber(values.kcal)}</strong><span>${escapeText("unit.kcal")}</span></div></div>
      ${statusIndicator(week.indicator, week.indicator === "?" ? "weekly.insufficient" : "aria.dailyStatus")}
    </div>
    <div class="weekly-status info-message">${escapeText(statusKey)}</div>
    <div class="macro-grid weekly-macros" aria-label="${escapeText("aria.macroSummary")}">
      ${macroCard("macro.protein", unavailable ? null : values.protein)}${macroCard("macro.fat", unavailable ? null : values.fat)}${macroCard("macro.carbs", unavailable ? null : values.carbs)}
    </div>
  </section>`;
}

function renderCustomSelect({ id, name, labelKey, value, options }) {
  const selected = options.find(([optionValue]) => optionValue === value) || options[0];
  return `<div class="field custom-select-field">
    <label id="${id}-label">${escapeText(labelKey)}</label>
    <div class="custom-select" data-custom-select="${id}">
      <input id="${id}" type="hidden" name="${name}" value="${escapeHtml(selected[0])}" />
      <button class="select-trigger" type="button" data-select-toggle aria-haspopup="listbox" aria-expanded="false" aria-labelledby="${id}-label ${id}-current">
        <span id="${id}-current" data-select-current>${escapeText(selected[1])}</span><span class="select-chevron" aria-hidden="true">⌄</span>
      </button>
      <div class="select-menu" role="listbox" aria-labelledby="${id}-label" hidden>
        ${options.map(([optionValue, optionLabel]) => `<button class="select-option" type="button" role="option" aria-selected="${optionValue === selected[0]}" data-select-option data-value="${escapeHtml(optionValue)}">${escapeText(optionLabel)}</button>`).join("")}
      </div>
    </div>
  </div>`;
}

function renderSettings() {
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
  const calculator = state.settings.calculator;
  const bmr = calculateBmr(calculator);
  const calculatedMaintenance = state.settings.calculatedMaintenanceKcal;
  const effectiveMaintenance = effectiveMaintenanceKcal(state.settings);
  const calculatedTarget = state.settings.calculatedTargetKcal;
  const weight = calculator.weightKg;
  const recommendedProtein = weight === null ? null : Number(weight) * 2;
  const recommendedFat = weight === null ? null : Number(weight);
  const recommendedCarbs = calculatedTarget === null || weight === null
    ? null
    : (Number(calculatedTarget) - recommendedProtein * 4 - recommendedFat * 9) / 4;
  const activityLevel = calculator.activityLevel || 0;
  const activitySummary = activityLevel ? activitySummaryHtml(activityLevel) : escapeText("calculator.activityChoose");
  const goalPercentageHidden = state.settings.mode === "maintenance" ? "hidden" : "";
  const connectionKey = navigator.onLine ? (state.offlineReady ? "connection.ready" : "connection.online") : "connection.offline";
  return `<section class="screen">
    <header class="screen-header"><div><h1>${escapeText("settings.title")}</h1></div></header>
    <form id="settings-form" class="settings-card">
      <h2>${escapeText("settings.goalHeading")}</h2>
      <p>${escapeText("settings.goalDescription")}</p>
      ${renderCustomSelect({ id: "goal-mode", name: "mode", labelKey: "calculator.modeLabel", value: state.settings.mode, options: [["deficit", "calculator.mode.deficit"], ["maintenance", "calculator.mode.maintenance"], ["surplus", "calculator.mode.surplus"]] })}
      <div class="field goal-percent" ${goalPercentageHidden}><label for="goal-percent">${escapeText("calculator.percentLabel")} <output id="goal-percent-value">${state.settings.goalPercent}%</output></label><input id="goal-percent" name="goalPercent" type="range" min="5" max="20" step="1" value="${state.settings.goalPercent}" /></div>
    </form>
    <section class="settings-card calculator-card">
      <h2>${escapeText("calculator.title")}</h2>
      <p>${escapeText("calculator.description")}</p>
      <form id="calculator-form">
        <div class="field-grid">
          <div class="field"><label for="calculator-age">${escapeText("calculator.age")}</label><input id="calculator-age" name="age" type="text" inputmode="numeric" autocomplete="off" value="${calculator.age === null ? "" : escapeHtml(String(calculator.age))}" /></div>
          <div class="field"><label for="calculator-height">${escapeText("calculator.height")}</label><input id="calculator-height" name="heightCm" type="text" inputmode="decimal" autocomplete="off" value="${calculator.heightCm === null ? "" : escapeHtml(String(calculator.heightCm))}" /></div>
          <div class="field"><label for="calculator-weight">${escapeText("calculator.weight")}</label><input id="calculator-weight" name="weightKg" type="text" inputmode="decimal" autocomplete="off" value="${calculator.weightKg === null ? "" : escapeHtml(String(calculator.weightKg))}" /></div>
          ${renderCustomSelect({ id: "calculator-sex", name: "sex", labelKey: "calculator.sex", value: calculator.sex || "", options: [["", "calculator.notSet"], ["male", "calculator.male"], ["female", "calculator.female"]] })}
        </div>
        <div class="field activity-field">
          <label for="activity-level">${escapeText("calculator.activityLabel")}</label>
          <input id="activity-level" name="activityLevel" type="range" min="0" max="5" step="1" value="${activityLevel}" />
          <output id="activity-summary" class="activity-summary">${activitySummary}</output>
        </div>
        <div class="field"><label for="strength-workouts">${escapeText("calculator.strengthWorkouts")}</label><input id="strength-workouts" name="strengthWorkoutsPerWeek" type="number" inputmode="numeric" min="0" max="7" step="1" placeholder="0–7" value="${calculator.strengthWorkoutsPerWeek === null ? "" : escapeHtml(String(calculator.strengthWorkoutsPerWeek))}" /></div>
        <div class="calculator-results">
          <div><span>${escapeText("calculator.bmr")}</span><strong>${bmr === null ? "—" : `${formatNumber(bmr)} ${escapeText("unit.kcal")}`}</strong></div>
          <div><span>${escapeText("calculator.calculatedMaintenance")}</span><strong>${calculatedMaintenance === null ? "—" : `${formatNumber(calculatedMaintenance)} ${escapeText("unit.kcal")}`}</strong></div>
          <div><span>${escapeText("calculator.effectiveMaintenance")}</span><strong>${effectiveMaintenance === null ? "—" : `${formatNumber(effectiveMaintenance)} ${escapeText("unit.kcal")}`}</strong></div>
          <div><span>${escapeText("calculator.calculatedTarget")}</span><strong>${calculatedTarget === null ? "—" : `${formatNumber(calculatedTarget)} ${escapeText("unit.kcal")}`}</strong></div>
        </div>
        <details class="manual-support">
          <summary>${escapeText("calculator.adjustMaintenance")}</summary>
          <p>${escapeText("calculator.calculatedMaintenance")} · ${calculatedMaintenance === null ? "—" : `${formatNumber(calculatedMaintenance)} ${escapeText("unit.kcal")}`}</p>
          <div class="field"><label for="manual-maintenance">${escapeText("calculator.manualMaintenance")}</label><input id="manual-maintenance" name="manualMaintenanceKcal" type="text" inputmode="decimal" autocomplete="off" placeholder="${escapeText("calculator.manualPlaceholder")}" value="${state.settings.manualMaintenanceKcal === null ? "" : escapeHtml(String(state.settings.manualMaintenanceKcal))}" /></div>
          <p>${escapeText("calculator.manualHelp")}</p>
        </details>
        <div class="recommendations">
          <h3>${escapeText("calculator.macroRecommendations")}</h3>
          <div class="recommendation-grid">
            ${recommendationCard("macro.protein", recommendedProtein)}${recommendationCard("macro.fat", recommendedFat)}${recommendationCard("macro.carbs", recommendedCarbs)}
          </div>
        </div>
        <p class="muted tiny">${escapeText("calculator.recalculateHelp")}</p>
        <div class="form-actions"><button class="secondary-button full" type="submit">${escapeText("calculator.recalculate")}</button></div>
      </form>
    </section>
    <div class="settings-card language-card">
      <h2>${escapeText("settings.languageHeading")}</h2>
      ${renderCustomSelect({ id: "language-select", name: "language", labelKey: "settings.languageLabel", value: state.language, options: [["uk", "settings.ukrainian"], ["en", "settings.english"]] })}
    </div>
    <div class="settings-card">
      <h2>${escapeText("settings.backupHeading")}</h2>
      <p>${escapeText("settings.backupDescription")}</p>
      <div class="backup-actions">
        <button class="secondary-button full" type="button" data-action="export-backup">${icon("download", 18)} ${escapeText("settings.export")}</button>
        <button class="secondary-button full" type="button" data-action="import-open">${icon("upload", 18)} ${escapeText("settings.restore")}</button>
        <input id="backup-file" class="file-input" type="file" accept="application/json,.json" aria-label="${escapeText("settings.restore")}" />
      </div>
    </div>
    <div class="settings-card data-card">
      <h2>${escapeText("settings.dataHeading")}</h2>
      <p>${escapeText("settings.dataDescription")}</p>
      <button class="danger-button" type="button" data-action="reset-open">${escapeText("settings.deleteAll")}</button>
    </div>
    <div class="notice settings-notice"><div class="offline-status ${navigator.onLine ? "" : "offline"}"><span class="online-indicator" aria-hidden="true"></span><span>${escapeText(connectionKey)}</span></div><div>${escapeText(installed ? "settings.installed" : "settings.installHint")}</div></div>
  </section>`;
}

function activitySummaryHtml(level) {
  const safeLevel = Number(level);
  if (!Number.isInteger(safeLevel) || safeLevel < 1 || safeLevel > 5) return escapeText("calculator.activityChoose");
  const factor = ACTIVITY_FACTORS[safeLevel - 1].toFixed(2);
  return `<strong>${escapeText(`calculator.activity.${safeLevel}.name`)} · ×${factor}</strong><span>${escapeText(`calculator.activity.${safeLevel}.description`)} ${escapeText(`calculator.activity.${safeLevel}.steps`)}</span>`;
}

function recommendationCard(labelKey, value) {
  return `<div><span>${escapeText(labelKey)}</span><strong>${value === null ? "—" : `${formatNumber(value)} ${escapeText("unit.grams")}`}</strong></div>`;
}

function updateCalculatorValues(calculator, plan, settings) {
  const bmr = calculateBmr(calculator);
  const calculatedMaintenance = plan?.calculatedMaintenanceKcal ?? settings.calculatedMaintenanceKcal;
  const effectiveMaintenance = effectiveMaintenanceKcal(settings);
  const target = settings.targetKcal;
  const results = [...document.querySelectorAll(".calculator-results strong")];
  [bmr, calculatedMaintenance, effectiveMaintenance, target].forEach((value, index) => {
    if (results[index]) results[index].textContent = value === null ? "—" : `${formatNumber(value)} ${t("unit.kcal")}`;
  });
  const weight = calculator.weightKg === null ? null : Number(calculator.weightKg);
  const recommendations = [
    weight === null ? null : 2 * weight,
    weight,
    target === null || weight === null ? null : (Number(target) - 2 * weight * 4 - weight * 9) / 4,
  ];
  document.querySelectorAll(".recommendation-grid strong").forEach((element, index) => {
    const value = recommendations[index];
    element.textContent = value === null || value === undefined ? "—" : `${formatNumber(value)} ${t("unit.grams")}`;
  });
  const supportSummary = document.querySelector(".manual-support > p");
  if (supportSummary) supportSummary.textContent = `${t("calculator.calculatedMaintenance")} · ${calculatedMaintenance === null ? "—" : `${formatNumber(calculatedMaintenance)} ${t("unit.kcal")}`}`;
}

function updateGoalModePresentation(mode) {
  const percentageField = document.querySelector(".goal-percent");
  if (percentageField) percentageField.hidden = mode === "maintenance";
}

function closeCustomSelects(except = null) {
  document.querySelectorAll(".custom-select.is-open").forEach((select) => {
    if (select === except) return;
    select.classList.remove("is-open");
    select.querySelector("[data-select-toggle]")?.setAttribute("aria-expanded", "false");
    const menu = select.querySelector(".select-menu");
    if (menu) menu.hidden = true;
  });
}

function setCustomSelectValue(select, value) {
  if (!select) return;
  const input = select.querySelector('input[type="hidden"]');
  const option = [...select.querySelectorAll("[data-select-option]")].find((item) => item.dataset.value === String(value));
  if (!input || !option) return;
  input.value = option.dataset.value;
  select.querySelector("[data-select-current]").textContent = option.textContent;
  select.querySelectorAll("[data-select-option]").forEach((item) => item.setAttribute("aria-selected", String(item === option)));
}

function closeModal() {
  modalRoot.innerHTML = "";
  state.entryDraft = null;
  state.confirmation = null;
}

function modalFrame(title, content) {
  modalRoot.innerHTML = `<div class="sheet-backdrop" data-action="backdrop-close"><section class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}"><div class="sheet-handle" aria-hidden="true"></div><div class="sheet-head"><h2>${escapeHtml(title)}</h2><button class="sheet-close" type="button" data-action="close-modal" aria-label="${escapeText("aria.close")}">${icon("close", 19)}</button></div>${content}</section></div>`;
}

function openProductModal(product = null, afterSave = null) {
  const editing = Boolean(product);
  const content = `<form id="product-form" data-id="${editing ? escapeHtml(product.id) : ""}" data-after-save="${afterSave || ""}">
    <div class="field"><label for="product-name">${escapeText("form.productName")}</label><input id="product-name" name="name" required maxlength="80" autocomplete="off" value="${escapeHtml(product?.name || "")}" /></div>
    <div class="field-grid">
      <div class="field"><label for="product-kcal">${escapeText("form.kcalPer100")}</label><input id="product-kcal" name="kcalPer100" type="text" inputmode="decimal" data-numeric="true" required value="${product ? escapeHtml(product.kcalPer100) : ""}" /></div>
      <div class="field"><label for="product-protein">${escapeText("form.protein")}</label><input id="product-protein" name="proteinPer100" type="text" inputmode="decimal" data-numeric="true" required value="${product ? escapeHtml(product.proteinPer100) : ""}" /></div>
      <div class="field"><label for="product-fat">${escapeText("form.fat")}</label><input id="product-fat" name="fatPer100" type="text" inputmode="decimal" data-numeric="true" required value="${product ? escapeHtml(product.fatPer100) : ""}" /></div>
      <div class="field"><label for="product-carbs">${escapeText("form.carbs")}</label><input id="product-carbs" name="carbsPer100" type="text" inputmode="decimal" data-numeric="true" required value="${product ? escapeHtml(product.carbsPer100) : ""}" /></div>
    </div>
    <div class="field"><label for="product-note">${escapeText("form.source")}</label><input id="product-note" name="sourceNote" maxlength="160" placeholder="${escapeText("form.sourcePlaceholder")}" value="${escapeHtml(product?.sourceNote || "")}" /></div>
    <div class="form-actions"><button class="primary-button full" type="submit">${escapeText(editing ? "form.saveChanges" : "form.addProduct")}</button></div>
  </form>`;
  modalFrame(t(editing ? "form.editProduct" : "form.newProduct"), content);
  setTimeout(() => document.getElementById("product-name")?.focus(), 30);
}

function openEntryPicker(editEntryId = null, query = "", grams = null) {
  state.entryDraft = { editEntryId, grams };
  const content = `<p class="muted tiny">${escapeText("form.pickerHelp")}</p>
    <input id="entry-product-search" class="search-field" type="search" aria-label="${escapeText("form.searchProduct")}" placeholder="${escapeText("form.searchProduct")}" autocomplete="off" value="${escapeHtml(query)}" />
    <div id="picker-results" class="picker-results"></div>
    <button class="text-button" type="button" data-action="picker-new-product">${icon("plus", 16)} ${escapeText("form.createProduct")}</button>`;
  modalFrame(t("form.pickerTitle"), content);
  renderPickerResults(query);
  document.getElementById("entry-product-search")?.focus();
}

function renderPickerResults(query = "") {
  const target = document.getElementById("picker-results");
  if (!target) return;
  const normalized = String(query || "").trim().toLocaleLowerCase(numberLocale());
  const products = state.products.filter((product) => !normalized || product.name.toLocaleLowerCase(numberLocale()).includes(normalized));
  target.innerHTML = products.length ? products.map((product) => `<button class="picker-option" type="button" data-action="picker-select" data-id="${escapeHtml(product.id)}"><span><strong>${escapeHtml(product.name)}</strong><small>${formatNumber(product.kcalPer100)} ${escapeText("unit.kcal")} · ${macroTriplet(product.proteinPer100, product.fatPer100, product.carbsPer100)} / 100 ${escapeText("unit.grams")}</small></span>${icon("right", 17)}</button>`).join("") : `<div class="empty-state"><strong>${escapeText("form.notFoundProduct")}</strong><span>${escapeText("form.addProductToBase")}</span></div>`;
}

function openEntryForm(product, grams = 100, editEntryId = null, productId = product.id || null) {
  const parsedGrams = parseLocalizedNumber(grams);
  const amount = parsedGrams !== null && parsedGrams > 0 ? parsedGrams : 100;
  state.entryDraft = { product, grams: amount, editEntryId, productId };
  const macros = calculateMacros(product, amount);
  const content = `<form id="entry-form">
    <div class="notice">${escapeHtml(t("form.productPer100", { name: product.name, value: formatNumber(product.kcalPer100) }))}</div>
    <button class="text-button" type="button" data-action="entry-choose-product">${escapeText("form.changeProduct")}</button>
    <div class="field"><label for="entry-grams">${escapeText("form.amount")}</label><input id="entry-grams" name="grams" type="text" inputmode="decimal" data-numeric="true" required value="${escapeHtml(amount)}" /></div>
    <div id="entry-preview" class="amount-preview">${previewMacros(macros)}</div>
    <div class="form-actions"><button class="primary-button full" type="submit">${escapeText(editEntryId ? "form.saveEntry" : "form.addToDay")}</button></div>
  </form>`;
  modalFrame(t(editEntryId ? "form.editEntry" : "form.amountTitle"), content);
  document.getElementById("entry-grams")?.focus();
}

function previewMacros(macros) {
  return [["unit.kcal", macros.kcal, "unit.kcal"], ["macro.protein", macros.protein, "unit.grams"], ["macro.fat", macros.fat, "unit.grams"], ["macro.carbs", macros.carbs, "unit.grams"]].map(([key, value, unit]) => `<div><span>${escapeText(key)}</span><strong>${formatNumber(value)} ${escapeText(unit)}</strong></div>`).join("");
}

function openEditEntry(entry) {
  const product = state.products.find((item) => item.id === entry.productId) || { id: entry.productId, ...entry.snapshot };
  openEntryForm(product, entry.grams, entry.id, entry.productId);
}

async function saveProductFromForm(form) {
  const formData = new FormData(form);
  const name = String(formData.get("name") || "").trim();
  const values = Object.fromEntries(["kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"].map((key) => [key, parseLocalizedNumber(formData.get(key))]));
  if (!name || Object.values(values).some((value) => value === null || value < 0)) return showToast(t("form.productInvalid"));
  const existingId = form.dataset.id || null;
  const duplicate = state.products.find((product) => product.id !== existingId && product.name.trim().toLocaleLowerCase(numberLocale()) === name.toLocaleLowerCase(numberLocale()));
  if (duplicate) return showToast(t("form.duplicateProduct"));
  const product = {
    id: existingId || makeId("product"),
    name,
    ...values,
    sourceNote: String(formData.get("sourceNote") || "").trim(),
    updatedAt: Date.now(),
  };
  await saveProduct(product);
  const afterSave = form.dataset.afterSave;
  const previousEntryDraft = state.entryDraft ? { ...state.entryDraft } : null;
  closeModal();
  await refreshData();
  showToast(t(existingId ? "toast.productUpdated" : "toast.productAdded"));
  if (afterSave === "entry") openEntryForm(product, previousEntryDraft?.grams || 100, previousEntryDraft?.editEntryId || null);
}

async function saveProduct(product) {
  const tx = state.db.transaction(["products", "entries"], "readwrite");
  const done = transactionDone(tx);
  const productStore = tx.objectStore("products");
  const entryStore = tx.objectStore("entries");
  const oldRequest = productStore.get(product.id);
  oldRequest.onsuccess = () => {
    const wasExisting = Boolean(oldRequest.result);
    productStore.put(product);
    if (!wasExisting) return;
    const entriesRequest = entryStore.index("productId").getAll(product.id);
    entriesRequest.onsuccess = () => {
      for (const entry of entriesRequest.result || []) {
        entry.snapshot = snapshotForProduct(product);
        entryStore.put(entry);
      }
    };
  };
  await done;
}

async function saveEntryFromForm(form) {
  const draft = state.entryDraft;
  if (!draft?.product) return showToast(t("form.selectProductFirst"));
  const grams = parseLocalizedNumber(new FormData(form).get("grams"));
  if (grams === null) return showToast(t("form.numberInvalid"));
  if (grams <= 0) return showToast(t("form.gramsPositive"));
  const previous = draft.editEntryId ? state.entries.find((entry) => entry.id === draft.editEntryId) : null;
  const entry = {
    id: previous?.id || makeId("entry"),
    date: state.selectedDate,
    productId: draft.productId || null,
    grams,
    snapshot: snapshotForProduct(draft.product),
    createdAt: previous?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  const tx = state.db.transaction(["entries", "daySnapshots"], "readwrite");
  const done = transactionDone(tx);
  tx.objectStore("entries").put(entry);
  if (!daySnapshotFor(entry.date)) tx.objectStore("daySnapshots").put(createDaySnapshot(entry.date, state.settings));
  await done;
  closeModal();
  await refreshData();
  showToast(t(previous ? "toast.entryUpdated" : "toast.entryAdded"));
}

function showToast(message) {
  toastRoot.textContent = message;
  toastRoot.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toastRoot.classList.remove("show"), 2500);
}

function shiftSelectedDate(offset) {
  const date = dateFromKey(state.selectedDate);
  date.setDate(date.getDate() + offset);
  state.selectedDate = localDateKey(date);
  render();
}

function updateProductList() {
  const list = document.getElementById("product-list");
  if (list) list.innerHTML = renderProductCards(filterProducts(state.productQuery));
}

async function deleteEntryById(id) {
  const entry = state.entries.find((item) => item.id === id);
  if (!entry) return;
  openConfirmation({
    title: t("confirm.deleteEntryTitle"),
    message: t("confirm.deleteEntry", { name: entry.snapshot.name, date: readableDate(entry.date) }),
    confirmLabel: t("form.deleteEntryAria"),
    onConfirm: async () => {
      const tx = state.db.transaction(["entries", "daySnapshots"], "readwrite");
      const done = transactionDone(tx);
      tx.objectStore("entries").delete(id);
      if (entriesOn(entry.date).length === 1) tx.objectStore("daySnapshots").delete(entry.date);
      await done;
      await refreshData();
      showToast(t("toast.entryDeleted"));
    },
  });
}

async function deleteProductById(id) {
  const product = state.products.find((item) => item.id === id);
  if (!product) return;
  const usedEntries = await dbEntriesForProduct(id);
  const detail = usedEntries.length
    ? translateCount(state.language, "confirm.productEntries", usedEntries.length)
    : t("confirm.productNoEntries");
  openConfirmation({
    title: t("confirm.deleteProductTitle"),
    message: t("confirm.deleteProduct", { name: product.name, detail }),
    confirmLabel: t("products.delete"),
    onConfirm: async () => {
      const tx = state.db.transaction(["products", "entries"], "readwrite");
      const done = transactionDone(tx);
      tx.objectStore("products").delete(id);
      const entriesStore = tx.objectStore("entries");
      for (const entry of usedEntries) {
        entry.productId = null;
        entriesStore.put(entry);
      }
      await done;
      await refreshData();
      showToast(t("toast.productDeleted"));
    },
  });
}

async function saveSettingsFromForm(form) {
  const calculatorForm = document.getElementById("calculator-form");
  const calculatorDraft = calculatorForm ? Object.fromEntries([...new FormData(calculatorForm).entries()]) : null;
  const manualSupportOpen = document.querySelector(".manual-support")?.open || false;
  const formData = new FormData(form);
  const mode = String(formData.get("mode") || "");
  const goalPercent = Number(formData.get("goalPercent"));
  if (!GOAL_MODES.includes(mode) || (mode !== "maintenance" && (!Number.isInteger(goalPercent) || goalPercent < 5 || goalPercent > 20))) return showToast(t("form.settingsInvalid"));
  const nextGoalPercent = mode === "maintenance" ? state.settings.goalPercent : goalPercent;
  const nextSettings = { ...state.settings, mode, goalPercent: nextGoalPercent };
  const targetKcal = derivedTargetFor(nextSettings);
  await dbPut("settings", {
    ...nextSettings,
    key: "app",
    targetKcal,
    language: state.language,
    calculatedTargetKcal: targetKcal,
    initialized: true,
  });
  await refreshData();
  const refreshedForm = document.getElementById("calculator-form");
  if (calculatorDraft && refreshedForm) {
    for (const [name, value] of Object.entries(calculatorDraft)) {
      const field = refreshedForm.elements.namedItem(name);
      if (!field) continue;
      if (field.type === "hidden" && field.closest(".custom-select")) setCustomSelectValue(field.closest(".custom-select"), value);
      else field.value = value;
    }
    const activity = refreshedForm.elements.namedItem("activityLevel");
    const summary = document.getElementById("activity-summary");
    if (activity && summary) summary.innerHTML = activitySummaryHtml(Number(activity.value));
    const disclosure = document.querySelector(".manual-support");
    if (disclosure) disclosure.open = manualSupportOpen;
  }
  showToast(t(targetKcal === null ? "settings.goalNeedsMaintenance" : "settings.goalSaved"));
}

async function recalculateFromForm(form, { refresh = true, quiet = false } = {}) {
  const formData = new FormData(form);
  const readNumber = (key) => {
    const value = String(formData.get(key) || "").trim();
    return value === "" ? null : parseLocalizedNumber(value);
  };
  const sex = String(formData.get("sex") || "");
  const age = readNumber("age");
  const heightCm = readNumber("heightCm");
  const weightKg = readNumber("weightKg");
  const activityValue = Number(formData.get("activityLevel"));
  const workoutsValue = String(formData.get("strengthWorkoutsPerWeek") || "").trim();
  const workouts = workoutsValue === "" ? null : Number(workoutsValue);
  const manualValue = String(formData.get("manualMaintenanceKcal") || "").trim();
  const manualMaintenanceKcal = manualValue === "" ? null : parseLocalizedNumber(manualValue);
  const report = (key) => { if (!quiet) showToast(t(key)); };
  if ((age !== null && (!Number.isInteger(age) || age <= 0)) || (heightCm !== null && heightCm <= 0) || (weightKg !== null && weightKg <= 0)) return report("calculator.profileInvalid");
  if (workouts !== null && (!Number.isInteger(workouts) || workouts < 0 || workouts > 7)) return report("calculator.workoutsInvalid");
  if (manualValue !== "" && (manualMaintenanceKcal === null || manualMaintenanceKcal < 0)) return report("form.numberInvalid");
  const calculator = {
    sex: sex === "male" || sex === "female" ? sex : null,
    age,
    heightCm,
    weightKg,
    activityLevel: Number.isInteger(activityValue) && activityValue >= 1 && activityValue <= 5 ? activityValue : null,
    strengthWorkoutsPerWeek: workouts,
  };
  const settingsForCalculation = { ...state.settings, manualMaintenanceKcal };
  const plan = calculateCaloriePlan(calculator, settingsForCalculation);
  const targetKcal = plan?.calculatedTargetKcal ?? null;
  await dbPut("settings", {
    key: "app",
    ...state.settings,
    calculator,
    manualMaintenanceKcal,
    calculatedMaintenanceKcal: plan?.calculatedMaintenanceKcal ?? null,
    targetKcal,
    calculatedTargetKcal: targetKcal,
    language: state.language,
    initialized: true,
  });
  if (refresh) {
    await refreshData();
  } else {
    state.settings = normalizeSettings({
      ...state.settings,
      calculator,
      manualMaintenanceKcal,
      calculatedMaintenanceKcal: plan?.calculatedMaintenanceKcal ?? null,
      targetKcal,
      calculatedTargetKcal: targetKcal,
    });
    updateCalculatorValues(calculator, plan, state.settings);
  }
  if (!quiet) showToast(t(plan ? "calculator.calculationSaved" : "calculator.profileRequired"));
}

async function changeLanguage(language) {
  const nextLanguage = language === "en" ? "en" : "uk";
  if (nextLanguage === state.language) return;
  const form = document.getElementById("calculator-form");
  const draft = form ? Object.fromEntries([...new FormData(form).entries()]) : null;
  const manualSupportOpen = document.querySelector(".manual-support")?.open || false;
  await dbPut("settings", { key: "app", ...state.settings, language: nextLanguage, initialized: true });
  state.language = nextLanguage;
  state.settings.language = nextLanguage;
  render();
  if (draft) {
    const newForm = document.getElementById("calculator-form");
    for (const [name, value] of Object.entries(draft)) {
      const field = newForm?.elements.namedItem(name);
      if (!field) continue;
      if (field.type === "hidden" && field.closest(".custom-select")) setCustomSelectValue(field.closest(".custom-select"), value);
      else field.value = value;
    }
    const activity = newForm?.elements.namedItem("activityLevel");
    const summary = document.getElementById("activity-summary");
    if (activity && summary) summary.innerHTML = activitySummaryHtml(Number(activity.value));
    const disclosure = document.querySelector(".manual-support");
    if (disclosure) disclosure.open = manualSupportOpen;
  }
  showToast(t("settings.languageSaved"));
}

async function exportBackup() {
  const [products, entries, daySnapshots, storedSettings] = await Promise.all([
    dbGetAll("products"),
    dbGetAll("entries"),
    dbGetAll("daySnapshots"),
    dbGet("settings", "app"),
  ]);
  const settings = normalizeSettings(storedSettings);
  const backup = {
    app: "kbzhv-local-tracker",
    version: 2,
    exportedAt: new Date().toISOString(),
    products,
    entries,
    daySnapshots,
    settings: {
      targetKcal: settings.targetKcal,
      calculatedTargetKcal: settings.calculatedTargetKcal,
      language: settings.language,
      mode: settings.mode,
      goalPercent: settings.goalPercent,
      manualMaintenanceKcal: settings.manualMaintenanceKcal,
      calculatedMaintenanceKcal: settings.calculatedMaintenanceKcal,
      calculator: { ...settings.calculator },
    },
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `kbzhv-backup-${localDateKey()}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  showToast(t("toast.backupReady"));
}

async function replaceFromBackup(payload) {
  const data = validateBackup(payload);
  if (!data.ok) throw new Error(data.problems.join(" "));
  const tx = state.db.transaction(["products", "entries", "daySnapshots", "settings"], "readwrite");
  const done = transactionDone(tx);
  const products = tx.objectStore("products");
  const entries = tx.objectStore("entries");
  const daySnapshots = tx.objectStore("daySnapshots");
  const settings = tx.objectStore("settings");
  products.clear();
  entries.clear();
  daySnapshots.clear();
  settings.clear();
  for (const product of payload.products) products.put({
    ...product,
    name: String(product.name).trim(),
    kcalPer100: Number(product.kcalPer100),
    proteinPer100: Number(product.proteinPer100),
    fatPer100: Number(product.fatPer100),
    carbsPer100: Number(product.carbsPer100),
    sourceNote: String(product.sourceNote || ""),
  });
  for (const entry of payload.entries) entries.put({ ...entry });
  for (const snapshot of payload.daySnapshots) daySnapshots.put({ ...snapshot });
  settings.put({ key: "app", ...payload.settings, initialized: true });
  await done;
}

async function importBackupFile(file) {
  try {
    const payload = JSON.parse(await file.text());
    const validation = validateBackup(payload);
    if (!validation.ok) throw new Error(t("toast.backupInvalid"));
    openConfirmation({
      title: t("confirm.restoreTitle"),
      message: t("confirm.restoreMessage", { products: payload.products.length, entries: payload.entries.length }),
      confirmLabel: t("confirm.replaceData"),
      onConfirm: async () => {
        await replaceFromBackup(payload);
        await refreshData();
        showToast(t("toast.backupRestored"));
      },
    });
  } catch (error) {
    showToast(error instanceof Error ? error.message : t("toast.backupNotRead"));
  }
}

function openConfirmation({ title, message, confirmLabel, phrase = "", onConfirm }) {
  state.confirmation = { phrase, onConfirm };
  const content = `<p class="muted">${escapeHtml(message)}</p>
    <form id="confirm-form">
      ${phrase ? `<div class="field"><label for="confirm-phrase">${escapeHtml(t("confirm.resetPhrase", { phrase }))}</label><input id="confirm-phrase" name="phrase" autocomplete="off" autocapitalize="characters" required /></div>` : ""}
      <div class="form-actions">
        <button class="danger-button full" type="submit">${escapeHtml(confirmLabel)}</button>
        <button class="secondary-button full" type="button" data-action="close-modal">${escapeText("confirm.cancel")}</button>
      </div>
    </form>`;
  modalFrame(title, content);
  if (phrase) setTimeout(() => document.getElementById("confirm-phrase")?.focus(), 30);
}

async function executeConfirmation() {
  const confirmation = state.confirmation;
  closeModal();
  if (confirmation?.onConfirm) await confirmation.onConfirm();
}

function openResetConfirmation() {
  const phrase = t("confirm.resetPhraseValue");
  openConfirmation({
    title: t("confirm.resetTitle"),
    message: t("confirm.resetMessage"),
    confirmLabel: t("confirm.resetButton"),
    phrase,
    onConfirm: clearAllData,
  });
}

async function clearAllData() {
  const tx = state.db.transaction(["products", "entries", "daySnapshots", "settings"], "readwrite");
  const done = transactionDone(tx);
  tx.objectStore("products").clear();
  tx.objectStore("entries").clear();
  tx.objectStore("daySnapshots").clear();
  tx.objectStore("settings").put({ key: "app", ...defaultAppSettings(), initialized: true });
  await done;
  await refreshData();
  state.language = "uk";
  showToast(t("toast.dataDeleted"));
}

function setView(view) {
  if (!["today", "products", "history", "settings"].includes(view)) return;
  state.view = view;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("click", async (event) => {
  const selectOption = event.target.closest("[data-select-option]");
  if (selectOption) {
    const select = selectOption.closest(".custom-select");
    const input = select?.querySelector('input[type="hidden"]');
    if (!input) return;
    setCustomSelectValue(select, selectOption.dataset.value);
    closeCustomSelects();
    try {
      if (input.name === "language") await changeLanguage(input.value);
      else if (input.name === "mode") {
        updateGoalModePresentation(input.value);
        const form = document.getElementById("settings-form");
        if (form) await saveSettingsFromForm(form);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : t("error.cannotSave"));
    }
    return;
  }
  const selectToggle = event.target.closest("[data-select-toggle]");
  if (selectToggle) {
    const select = selectToggle.closest(".custom-select");
    const open = select?.classList.contains("is-open");
    closeCustomSelects(select);
    if (select && !open) {
      select.classList.add("is-open");
      selectToggle.setAttribute("aria-expanded", "true");
      const menu = select.querySelector(".select-menu");
      if (menu) menu.hidden = false;
    } else if (select) closeCustomSelects();
    return;
  }
  if (!event.target.closest(".custom-select")) closeCustomSelects();
  const navButton = event.target.closest("[data-view]");
  if (navButton) {
    const nextView = navButton.dataset.view;
    if (nextView === "today") state.selectedDate = localDateKey();
    setView(nextView);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  try {
    if (action === "close-modal" || (action === "backdrop-close" && event.target === button)) closeModal();
    else if (action === "date-step") shiftSelectedDate(Number(button.dataset.step));
    else if (action === "go-today") { state.selectedDate = localDateKey(); render(); }
    else if (action === "add-entry") openEntryPicker();
    else if (action === "new-product") openProductModal();
    else if (action === "edit-product") openProductModal(state.products.find((product) => product.id === id));
    else if (action === "delete-product") await deleteProductById(id);
    else if (action === "edit-entry") { const entry = state.entries.find((item) => item.id === id); if (entry) openEditEntry(entry); }
    else if (action === "delete-entry") await deleteEntryById(id);
    else if (action === "picker-select") {
      const product = state.products.find((item) => item.id === id);
      if (product) openEntryForm(product, state.entryDraft?.grams || 100, state.entryDraft?.editEntryId || null, product.id);
    } else if (action === "picker-new-product") openProductModal(null, "entry");
    else if (action === "entry-choose-product") openEntryPicker(state.entryDraft?.editEntryId || null, "", state.entryDraft?.grams || null);
    else if (action === "history-open-date") {
      const input = document.getElementById("history-date");
      if (input?.value) { state.selectedDate = input.value; setView("today"); }
    } else if (action === "open-history-day") { state.selectedDate = button.dataset.date; setView("today"); }
    else if (action === "history-more") { state.historyLimit += 60; render(); }
    else if (action === "export-backup") await exportBackup();
    else if (action === "import-open") document.getElementById("backup-file")?.click();
    else if (action === "reset-open") openResetConfirmation();
  } catch (error) {
    showToast(error instanceof Error ? error.message : t("error.cannotSave"));
  }
});

document.addEventListener("input", (event) => {
  if (event.target.id === "manual-maintenance") {
    clearTimeout(state.manualMaintenanceTimer);
    const form = event.target.form;
    state.manualMaintenanceTimer = setTimeout(() => {
      if (form) recalculateFromForm(form, { refresh: false, quiet: true }).catch((error) => showToast(error instanceof Error ? error.message : t("error.cannotSave")));
    }, 500);
  } else if (event.target.id === "goal-percent") {
    const output = document.getElementById("goal-percent-value");
    if (output) output.value = `${event.target.value}%`;
  } else if (event.target.id === "activity-level") {
    const summary = document.getElementById("activity-summary");
    if (summary) summary.innerHTML = activitySummaryHtml(Number(event.target.value));
  } else if (event.target.id === "product-search") {
    state.productQuery = event.target.value;
    updateProductList();
  } else if (event.target.id === "entry-product-search") {
    renderPickerResults(event.target.value);
  } else if (event.target.id === "entry-grams" && state.entryDraft?.product) {
    const parsedAmount = parseLocalizedNumber(event.target.value);
    state.entryDraft.grams = parsedAmount ?? event.target.value;
    const preview = document.getElementById("entry-preview");
    if (preview) preview.innerHTML = previewMacros(calculateMacros(state.entryDraft.product, parsedAmount !== null && parsedAmount > 0 ? parsedAmount : 0));
  }
});

document.addEventListener("change", async (event) => {
  if (event.target.id === "goal-percent") {
    const form = document.getElementById("settings-form");
    if (form) await saveSettingsFromForm(form);
  } else if (event.target.id === "selected-date" && event.target.value) {
    state.selectedDate = event.target.value;
    render();
  } else if (event.target.id === "backup-file" && event.target.files?.[0]) {
    await importBackupFile(event.target.files[0]);
    event.target.value = "";
  }
});

document.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    if (form.id === "product-form") await saveProductFromForm(form);
    else if (form.id === "entry-form") await saveEntryFromForm(form);
    else if (form.id === "settings-form") await saveSettingsFromForm(form);
    else if (form.id === "calculator-form") {
      clearTimeout(state.manualMaintenanceTimer);
      await recalculateFromForm(form);
    }
    else if (form.id === "confirm-form") {
      if (state.confirmation?.phrase && new FormData(form).get("phrase") !== state.confirmation.phrase) {
        showToast(t("confirm.wrongPhrase"));
        return;
      }
      await executeConfirmation();
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : t("error.cannotSave"));
  }
});

window.addEventListener("online", render);
window.addEventListener("offline", render);
const preventNativeZoomGesture = (event) => {
  if (event.cancelable) event.preventDefault();
};
for (const gestureName of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(gestureName, preventNativeZoomGesture, { capture: true, passive: false });
}
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && modalRoot.innerHTML) closeModal();
  if (event.key === "Escape") closeCustomSelects();
});

async function start() {
  try {
    await initializeStorage();
    if ("serviceWorker" in navigator && window.isSecureContext) {
      try {
        const registration = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
        await navigator.serviceWorker.ready;
        state.offlineReady = Boolean(registration.active || registration.waiting || navigator.serviceWorker.controller);
        if (state.view === "today") render();
      } catch {
        state.offlineReady = false;
      }
    }
  } catch (error) {
    state.loadError = error instanceof Error ? error.message : t("error.startup");
    render();
  }
}

start();
