import {
  DAILY_STATUS_THRESHOLD,
  DEFAULT_CALORIE_TARGET,
  SEED_PRODUCTS,
  calculateMacros,
  dailyStatus,
  snapshotForProduct,
  targetDifference,
  totalMacros,
  validateBackup,
} from "./core.mjs";

const DB_NAME = "kbzhv-local-tracker";
const DB_VERSION = 1;
const root = document.getElementById("main-content");
const navRoot = document.getElementById("bottom-nav");
const modalRoot = document.getElementById("modal-root");
const toastRoot = document.getElementById("toast");

const state = {
  db: null,
  view: "today",
  selectedDate: localDateKey(),
  products: [],
  entries: [],
  settings: { targetKcal: DEFAULT_CALORIE_TARGET },
  productQuery: "",
  historyLimit: 60,
  entryDraft: null,
  confirmation: null,
  offlineReady: false,
  toastTimer: null,
  loadError: "",
};

const numberFormat = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });
const kcalFormat = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric" });
const shortDateFormat = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", year: "numeric" });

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
  return (short ? shortDateFormat : dateFormat).format(dateFromKey(key));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function formatNumber(value) {
  return numberFormat.format(Number(value || 0));
}

function formatKcal(value) {
  return kcalFormat.format(Number(value || 0));
}

function makeId(prefix = "id") {
  return `${prefix}-${crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Помилка локальної бази даних."));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Не вдалося зберегти зміни."));
    transaction.onabort = () => reject(transaction.error || new Error("Збереження скасовано."));
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("Цей браузер не підтримує локальне сховище IndexedDB."));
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
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Не вдалося відкрити локальну базу даних."));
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
    tx.objectStore("settings").put({ key: "app", targetKcal: DEFAULT_CALORIE_TARGET, initialized: true });
    await done;
  }
  await refreshData();
}

async function refreshData() {
  const [products, entries, storedSettings] = await Promise.all([
    dbGetAll("products"),
    dbGetAll("entries"),
    dbGet("settings", "app"),
  ]);
  state.products = products.sort((a, b) => a.name.localeCompare(b.name, "uk"));
  state.entries = entries.sort((a, b) => a.createdAt - b.createdAt);
  state.settings = {
    targetKcal: storedSettings?.targetKcal === "" || storedSettings?.targetKcal === undefined ? DEFAULT_CALORIE_TARGET : storedSettings.targetKcal,
  };
  render();
}

function entriesOn(date) {
  return state.entries.filter((entry) => entry.date === date).sort((a, b) => a.createdAt - b.createdAt);
}

function totalsFor(date) {
  return totalMacros(entriesOn(date));
}

function renderNav() {
  const items = [
    ["today", "◷", "Сьогодні"],
    ["products", "◉", "Продукти"],
    ["history", "▤", "Історія"],
    ["settings", "⚙", "Налаштування"],
  ];
  navRoot.innerHTML = items.map(([view, icon, label]) => `
    <button class="nav-button ${state.view === view ? "active" : ""}" type="button" data-view="${view}" aria-current="${state.view === view ? "page" : "false"}">
      <span aria-hidden="true">${icon}</span><span>${label}</span>
    </button>`).join("");
}

function render() {
  if (state.loadError) {
    root.innerHTML = `<section class="screen"><div class="error-card"><strong>Не вдалося запустити трекер</strong><p>${escapeHtml(state.loadError)}</p><p>Спробуй відкрити апку в Safari або іншому сучасному браузері.</p></div></section>`;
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
  const target = state.settings.targetKcal;
  const difference = targetDifference(totals.kcal, target);
  const sign = dailyStatus(totals.kcal, entries.length > 0);
  const progress = target && target > 0 ? Math.min(100, Math.max(0, totals.kcal / target * 100)) : 0;
  const diffText = difference === null ? "Ціль вимкнена" : difference === 0 ? "Рівно ціль" : difference > 0 ? `На ${formatKcal(difference)} ккал вище цілі` : `Залишилось ${formatKcal(Math.abs(difference))} ккал до цілі`;

  const dayTitle = state.selectedDate === localDateKey() ? "Сьогодні" : readableDate(state.selectedDate);
  return `<section class="screen">
    <header class="screen-header">
      <div><div class="eyebrow">Твій журнал</div><h1>${escapeHtml(dayTitle)}</h1></div>
      <span class="online-indicator ${navigator.onLine ? "" : "offline"}">${navigator.onLine ? (state.offlineReady ? "Офлайн готово" : "Онлайн") : "Без мережі"}</span>
    </header>
    <div class="date-switcher" aria-label="Вибір дати">
      <button class="icon-button" type="button" data-action="date-step" data-step="-1" aria-label="Попередній день">‹</button>
      <input id="selected-date" type="date" value="${escapeHtml(state.selectedDate)}" aria-label="Дата журналу" />
      <button class="icon-button" type="button" data-action="date-step" data-step="1" aria-label="Наступний день">›</button>
      <button class="quiet-button" type="button" data-action="go-today">Сьогодні</button>
    </div>
    <div class="calorie-card">
      <div class="calorie-top">
        <div><div class="eyebrow">Калорії</div><div class="calorie-value"><strong>${formatKcal(totals.kcal)}</strong><span>ккал</span></div></div>
        <span class="status-pill ${sign === "+" ? "plus" : sign === "-" ? "minus" : ""}" aria-label="${sign ? `Денний знак ${sign}` : "Немає записів"}">${sign || "·"}</span>
      </div>
      ${target !== null ? `<div class="progress-track" aria-label="${formatKcal(progress)}% від цілі"><div class="progress-fill" style="width:${progress}%"></div></div>
        <div class="calorie-foot"><span>Ціль ${formatKcal(target)} ккал</span><span>${escapeHtml(diffText)}</span></div>` : `<div class="calorie-foot"><span>${escapeHtml(diffText)}</span><button class="text-button" type="button" data-view="settings">Увімкнути ціль</button></div>`}
    </div>
    <div class="macro-grid" aria-label="Підсумки макросів">
      ${macroCard("Білки", totals.protein)}${macroCard("Жири", totals.fat)}${macroCard("Вуглеводи", totals.carbs)}
    </div>
    <div class="section-heading"><h2>Записи за день</h2><span class="muted tiny">${entries.length} ${entries.length === 1 ? "запис" : "записів"}</span></div>
    ${entries.length ? `<div class="entry-list">${entries.map((entry) => renderEntryCard(entry)).join("")}</div>` : `<div class="empty-state"><strong>Поки немає записів</strong>Додай продукт і кількість у грамах.</div>`}
    <button class="sticky-add" type="button" data-action="add-entry" aria-label="Додати продукт">+</button>
  </section>`;
}

function macroCard(label, value) {
  return `<div class="macro-card"><span>${label}</span><strong>${formatNumber(value)} г</strong></div>`;
}

function renderEntryCard(entry) {
  const macros = calculateMacros(entry.snapshot, entry.grams);
  return `<article class="entry-card">
    <div>
      <div class="entry-title">${escapeHtml(entry.snapshot.name)}</div>
      <div class="entry-subtitle">${formatNumber(entry.grams)} г</div>
      <div class="entry-macros">Б ${formatNumber(macros.protein)} · Ж ${formatNumber(macros.fat)} · В ${formatNumber(macros.carbs)}</div>
    </div>
    <div><div class="entry-calories">${formatKcal(macros.kcal)} ккал</div>
      <div class="entry-actions">
        <button class="mini-action" type="button" data-action="edit-entry" data-id="${escapeHtml(entry.id)}" aria-label="Редагувати запис">✎</button>
        <button class="mini-action" type="button" data-action="delete-entry" data-id="${escapeHtml(entry.id)}" aria-label="Видалити запис">×</button>
      </div>
    </div>
  </article>`;
}

function renderProducts() {
  const products = filterProducts(state.productQuery);
  return `<section class="screen">
    <header class="screen-header"><div><div class="eyebrow">Твоя база</div><h1>Продукти</h1></div><button class="primary-button" type="button" data-action="new-product">+ Додати</button></header>
    <input class="search-field" id="product-search" type="search" placeholder="Пошук продукту" value="${escapeHtml(state.productQuery)}" autocomplete="off" />
    <div id="product-list" class="product-list">${renderProductCards(products)}</div>
    <p class="muted tiny">Значення на 100 г. Перевір оцінки за етикеткою конкретного продукту.</p>
  </section>`;
}

function filterProducts(query) {
  const normalized = String(query || "").trim().toLocaleLowerCase("uk");
  if (!normalized) return state.products;
  return state.products.filter((product) => `${product.name} ${product.sourceNote || ""}`.toLocaleLowerCase("uk").includes(normalized));
}

function renderProductCards(products) {
  if (!products.length) return `<div class="empty-state"><strong>${state.products.length ? "Нічого не знайдено" : "База поки порожня"}</strong>${state.products.length ? "Спробуй інший пошук." : "Додай перший продукт із даними на 100 г."}</div>`;
  return products.map((product) => `<article class="product-card">
    <div><h3>${escapeHtml(product.name)}</h3><div class="product-meta">Б ${formatNumber(product.proteinPer100)} · Ж ${formatNumber(product.fatPer100)} · В ${formatNumber(product.carbsPer100)} г / 100 г</div>${product.sourceNote ? `<div class="product-note">${escapeHtml(product.sourceNote)}</div>` : ""}</div>
    <div><div class="product-energy">${formatKcal(product.kcalPer100)} ккал</div><div class="entry-actions">
      <button class="mini-action" type="button" data-action="edit-product" data-id="${escapeHtml(product.id)}" aria-label="Редагувати продукт">✎</button>
      <button class="mini-action" type="button" data-action="delete-product" data-id="${escapeHtml(product.id)}" aria-label="Видалити продукт">×</button>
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
  return `<section class="screen">
    <header class="screen-header"><div><div class="eyebrow">Попередні дні</div><h1>Історія</h1></div><span class="muted tiny">${days.length} днів</span></header>
    <div class="date-switcher"><span></span><input id="history-date" type="date" value="${escapeHtml(state.selectedDate)}" aria-label="Перейти до дати" /><span></span><button class="quiet-button" type="button" data-action="history-open-date">Відкрити</button></div>
    ${visible.length ? `<div class="history-list">${visible.map((day) => {
      const sign = dailyStatus(day.totals.kcal, true);
      const difference = targetDifference(day.totals.kcal, state.settings.targetKcal);
      const delta = difference === null ? "" : difference >= 0 ? `+${formatKcal(difference)} до цілі` : `${formatKcal(difference)} до цілі`;
      return `<button class="history-card ${day.date === state.selectedDate ? "selected" : ""}" type="button" data-action="open-history-day" data-date="${escapeHtml(day.date)}">
        <div><div class="history-date">${escapeHtml(readableDate(day.date, true))}</div><div class="history-detail">Б ${formatNumber(day.totals.protein)} · Ж ${formatNumber(day.totals.fat)} · В ${formatNumber(day.totals.carbs)} г${delta ? ` · ${escapeHtml(delta)}` : ""}</div></div>
        <div class="history-kcal">${formatKcal(day.totals.kcal)} ккал</div><span class="status-pill ${sign === "+" ? "plus" : "minus"}">${sign}</span>
      </button>`;
    }).join("")}</div>${days.length > visible.length ? `<button class="secondary-button full" type="button" data-action="history-more">Показати ще дні</button>` : ""}` : `<div class="empty-state"><strong>Історія з’явиться тут</strong>Після першого запису можна буде швидко повернутися до будь-якого дня.</div>`}
  </section>`;
}

function renderSettings() {
  const target = state.settings.targetKcal;
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
  return `<section class="screen">
    <header class="screen-header"><div><div class="eyebrow">Локально на цьому пристрої</div><h1>Налаштування</h1></div></header>
    <form id="settings-form" class="settings-card">
      <h2>Денна ціль</h2>
      <p>Відхилення на екрані дня рахується як факт мінус ціль. Знак у історії, як у таблиці, використовує окремий фіксований поріг 4 000 ккал.</p>
      <div class="field"><label for="target-kcal">Ціль калорій, ккал</label><input id="target-kcal" name="targetKcal" type="number" inputmode="decimal" min="0" step="1" placeholder="Порожньо — без цілі" value="${target === null ? "" : escapeHtml(target)}" /></div>
      <button class="secondary-button full" type="submit">Зберегти ціль</button>
    </form>
    <div class="settings-card">
      <h2>Резервна копія</h2>
      <p>Файл містить продукти, історію харчування та ціль. Збережи його в «Файли» або в обране хмарне сховище.</p>
      <div class="backup-actions">
        <button class="secondary-button full" type="button" data-action="export-backup">Експортувати резервну копію</button>
        <button class="secondary-button full" type="button" data-action="import-open">Відновити з файлу</button>
        <input id="backup-file" class="file-input" type="file" accept="application/json,.json" aria-label="Вибрати резервну копію" />
      </div>
    </div>
    <div class="settings-card">
      <h2>Дані на пристрої</h2>
      <p>Продукти й журнал зберігаються в IndexedDB цього браузера. Дані не надсилаються на сервер.</p>
      <div class="divider"></div>
      <button class="danger-button" type="button" data-action="reset-open">Видалити всі дані</button>
    </div>
    <div class="notice">${installed ? "Апка відкрита з Home Screen." : "Щоб додати на Home Screen: відкрий апку у Safari → Поділитися → Add to Home Screen → Open as Web App."} Для офлайн-режиму перше завантаження має пройти через HTTPS.</div>
    <p class="muted tiny">Поточний день без записів у журналі не позначається «−».</p>
  </section>`;
}

function closeModal() {
  modalRoot.innerHTML = "";
  state.entryDraft = null;
  state.confirmation = null;
}

function modalFrame(title, content, closeLabel = "Закрити") {
  modalRoot.innerHTML = `<div class="sheet-backdrop" data-action="backdrop-close"><section class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}"><div class="sheet-handle" aria-hidden="true"></div><div class="sheet-head"><h2>${escapeHtml(title)}</h2><button class="sheet-close" type="button" data-action="close-modal" aria-label="${closeLabel}">×</button></div>${content}</section></div>`;
}

function openProductModal(product = null, afterSave = null) {
  const editing = Boolean(product);
  const content = `<form id="product-form" data-id="${editing ? escapeHtml(product.id) : ""}" data-after-save="${afterSave || ""}">
    <div class="field"><label for="product-name">Назва</label><input id="product-name" name="name" required maxlength="80" autocomplete="off" value="${escapeHtml(product?.name || "")}" /></div>
    <div class="field-grid">
      <div class="field"><label for="product-kcal">Ккал / 100 г</label><input id="product-kcal" name="kcalPer100" type="number" inputmode="decimal" min="0" step="any" required value="${product ? escapeHtml(product.kcalPer100) : ""}" /></div>
      <div class="field"><label for="product-protein">Білки, г</label><input id="product-protein" name="proteinPer100" type="number" inputmode="decimal" min="0" step="any" required value="${product ? escapeHtml(product.proteinPer100) : ""}" /></div>
      <div class="field"><label for="product-fat">Жири, г</label><input id="product-fat" name="fatPer100" type="number" inputmode="decimal" min="0" step="any" required value="${product ? escapeHtml(product.fatPer100) : ""}" /></div>
      <div class="field"><label for="product-carbs">Вуглеводи, г</label><input id="product-carbs" name="carbsPer100" type="number" inputmode="decimal" min="0" step="any" required value="${product ? escapeHtml(product.carbsPer100) : ""}" /></div>
    </div>
    <div class="field"><label for="product-note">Джерело / точність</label><input id="product-note" name="sourceNote" maxlength="160" placeholder="Наприклад: етикетка, оцінка" value="${escapeHtml(product?.sourceNote || "")}" /></div>
    <p class="muted tiny">Ці значення застосовуються до записів цього продукту, як формули VLOOKUP у таблиці.</p>
    <div class="form-actions"><button class="primary-button full" type="submit">${editing ? "Зберегти зміни" : "Додати продукт"}</button></div>
  </form>`;
  modalFrame(editing ? "Редагувати продукт" : "Новий продукт", content);
  setTimeout(() => document.getElementById("product-name")?.focus(), 30);
}

function openEntryPicker(editEntryId = null, query = "", grams = null) {
  state.entryDraft = { editEntryId, grams };
  const content = `<p class="muted tiny">Вибери продукт із бази. Харчова цінність береться на 100 г.</p>
    <input id="entry-product-search" class="search-field" type="search" placeholder="Знайти продукт" autocomplete="off" value="${escapeHtml(query)}" />
    <div id="picker-results" class="picker-results"></div>
    <button class="text-button" type="button" data-action="picker-new-product">+ Створити продукт</button>`;
  modalFrame("Додати до журналу", content);
  renderPickerResults(query);
  document.getElementById("entry-product-search")?.focus();
}

function renderPickerResults(query = "") {
  const target = document.getElementById("picker-results");
  if (!target) return;
  const normalized = String(query || "").trim().toLocaleLowerCase("uk");
  const products = state.products.filter((product) => !normalized || product.name.toLocaleLowerCase("uk").includes(normalized));
  target.innerHTML = products.length ? products.map((product) => `<button class="picker-option" type="button" data-action="picker-select" data-id="${escapeHtml(product.id)}"><span><strong>${escapeHtml(product.name)}</strong><small>${formatKcal(product.kcalPer100)} ккал · Б ${formatNumber(product.proteinPer100)} · Ж ${formatNumber(product.fatPer100)} · В ${formatNumber(product.carbsPer100)} / 100 г</small></span><span aria-hidden="true">›</span></button>`).join("") : `<div class="empty-state"><strong>Не знайшов продукт</strong>Додай його до бази кнопкою нижче.</div>`;
}

function openEntryForm(product, grams = 100, editEntryId = null, productId = product.id || null) {
  state.entryDraft = { product, grams: Number(grams), editEntryId, productId };
  const macros = calculateMacros(product, Number(grams) || 0);
  const content = `<form id="entry-form">
    <div class="notice">${escapeHtml(product.name)} · на 100 г: ${formatKcal(product.kcalPer100)} ккал</div>
    <button class="text-button" type="button" data-action="entry-choose-product">Змінити продукт</button>
    <div class="field"><label for="entry-grams">Кількість, г</label><input id="entry-grams" name="grams" type="number" inputmode="decimal" min="0.1" step="0.1" required value="${escapeHtml(grams)}" /></div>
    <div id="entry-preview" class="amount-preview">${previewMacros(macros)}</div>
    <div class="form-actions"><button class="primary-button full" type="submit">${editEntryId ? "Зберегти запис" : "Додати до дня"}</button></div>
  </form>`;
  modalFrame(editEntryId ? "Редагувати запис" : "Кількість", content);
  document.getElementById("entry-grams")?.focus();
}

function previewMacros(macros) {
  return [["ккал", macros.kcal], ["Білки", macros.protein], ["Жири", macros.fat], ["Вуглеводи", macros.carbs]].map(([label, value]) => `<div><span>${label}</span><strong>${formatNumber(value)}</strong></div>`).join("");
}

function openEditEntry(entry) {
  const product = state.products.find((item) => item.id === entry.productId) || { id: entry.productId, ...entry.snapshot };
  openEntryForm(product, entry.grams, entry.id, entry.productId);
}

async function saveProductFromForm(form) {
  const formData = new FormData(form);
  const name = String(formData.get("name") || "").trim();
  const values = Object.fromEntries(["kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"].map((key) => [key, Number(formData.get(key))]));
  if (!name || Object.values(values).some((value) => !Number.isFinite(value) || value < 0)) return showToast("Перевір назву та числові значення.");
  const existingId = form.dataset.id || null;
  const duplicate = state.products.find((product) => product.id !== existingId && product.name.trim().toLocaleLowerCase("uk") === name.toLocaleLowerCase("uk"));
  if (duplicate) return showToast("Продукт із такою назвою вже є в базі.");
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
  showToast(existingId ? "Продукт оновлено." : "Продукт додано.");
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
  if (!draft?.product) return showToast("Спочатку вибери продукт.");
  const grams = Number(new FormData(form).get("grams"));
  if (!Number.isFinite(grams) || grams <= 0) return showToast("Вкажи кількість грамів більше нуля.");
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
  await dbPut("entries", entry);
  closeModal();
  await refreshData();
  showToast(previous ? "Запис оновлено." : "Додано до журналу.");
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
    title: "Видалити запис?",
    message: `Запис «${entry.snapshot.name}» за ${readableDate(entry.date)} буде видалено з журналу.`,
    confirmLabel: "Видалити запис",
    onConfirm: async () => {
      await dbDelete("entries", id);
      await refreshData();
      showToast("Запис видалено.");
    },
  });
}

async function deleteProductById(id) {
  const product = state.products.find((item) => item.id === id);
  if (!product) return;
  const usedEntries = await dbEntriesForProduct(id);
  const detail = usedEntries.length
    ? `У журналі залишиться ${usedEntries.length} ${usedEntries.length === 1 ? "запис" : "записів"}; дані продукту збережені в кожному записі.`
    : "Він зникне з бази продуктів.";
  openConfirmation({
    title: "Видалити продукт?",
    message: `«${product.name}». ${detail}`,
    confirmLabel: "Видалити продукт",
    onConfirm: async () => {
      await dbDelete("products", id);
      await refreshData();
      showToast("Продукт видалено.");
    },
  });
}

async function saveSettingsFromForm(form) {
  const value = String(new FormData(form).get("targetKcal") || "").trim();
  const targetKcal = value === "" ? null : Number(value);
  if (targetKcal !== null && (!Number.isFinite(targetKcal) || targetKcal < 0)) return showToast("Ціль має бути невід’ємним числом.");
  await dbPut("settings", { key: "app", targetKcal, initialized: true });
  await refreshData();
  showToast(targetKcal === null ? "Ціль вимкнено." : "Ціль збережено.");
}

async function exportBackup() {
  const [products, entries, settings] = await Promise.all([dbGetAll("products"), dbGetAll("entries"), dbGet("settings", "app")]);
  const backup = {
    app: "kbzhv-local-tracker",
    version: 1,
    exportedAt: new Date().toISOString(),
    products,
    entries,
    settings: { targetKcal: settings?.targetKcal === undefined ? DEFAULT_CALORIE_TARGET : settings.targetKcal },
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
  showToast("Резервну копію підготовлено.");
}

async function replaceFromBackup(payload) {
  const data = validateBackup(payload);
  if (!data.ok) throw new Error(data.problems.join(" "));
  const tx = state.db.transaction(["products", "entries", "settings"], "readwrite");
  const done = transactionDone(tx);
  const products = tx.objectStore("products");
  const entries = tx.objectStore("entries");
  const settings = tx.objectStore("settings");
  products.clear();
  entries.clear();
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
  for (const entry of payload.entries) entries.put({ ...entry, grams: Number(entry.grams) });
  settings.put({ key: "app", targetKcal: payload.settings.targetKcal === undefined ? DEFAULT_CALORIE_TARGET : payload.settings.targetKcal, initialized: true });
  await done;
}

async function importBackupFile(file) {
  try {
    const payload = JSON.parse(await file.text());
    const validation = validateBackup(payload);
    if (!validation.ok) throw new Error(validation.problems.join(" "));
    openConfirmation({
      title: "Відновити резервну копію?",
      message: `Файл містить ${payload.products.length} продуктів і ${payload.entries.length} записів. Відновлення замінить поточні дані на цьому пристрої.`,
      confirmLabel: "Замінити дані",
      onConfirm: async () => {
        await replaceFromBackup(payload);
        await refreshData();
        showToast("Резервну копію відновлено.");
      },
    });
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Не вдалося прочитати файл.");
  }
}

function openConfirmation({ title, message, confirmLabel, phrase = "", onConfirm }) {
  state.confirmation = { phrase, onConfirm };
  const content = `<p class="muted">${escapeHtml(message)}</p>
    <form id="confirm-form">
      ${phrase ? `<div class="field"><label for="confirm-phrase">Щоб продовжити, введи «${escapeHtml(phrase)}»</label><input id="confirm-phrase" name="phrase" autocomplete="off" autocapitalize="characters" required /></div>` : ""}
      <div class="form-actions">
        <button class="danger-button full" type="submit">${escapeHtml(confirmLabel)}</button>
        <button class="secondary-button full" type="button" data-action="close-modal">Скасувати</button>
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
  openConfirmation({
    title: "Видалити всі дані?",
    message: "Буде видалено всі продукти, записи за всі дні та налаштування. Експортуй резервну копію перед очищенням, якщо хочеш зберегти дані.",
    confirmLabel: "Видалити назавжди",
    phrase: "ВИДАЛИТИ",
    onConfirm: clearAllData,
  });
}

async function clearAllData() {
  const tx = state.db.transaction(["products", "entries", "settings"], "readwrite");
  const done = transactionDone(tx);
  tx.objectStore("products").clear();
  tx.objectStore("entries").clear();
  tx.objectStore("settings").put({ key: "app", targetKcal: DEFAULT_CALORIE_TARGET, initialized: true });
  await done;
  await refreshData();
  showToast("Локальні дані видалено.");
}

function setView(view) {
  if (!["today", "products", "history", "settings"].includes(view)) return;
  state.view = view;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("click", async (event) => {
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
    showToast(error instanceof Error ? error.message : "Не вдалося виконати дію.");
  }
});

document.addEventListener("input", (event) => {
  if (event.target.id === "product-search") {
    state.productQuery = event.target.value;
    updateProductList();
  } else if (event.target.id === "entry-product-search") {
    renderPickerResults(event.target.value);
  } else if (event.target.id === "entry-grams" && state.entryDraft?.product) {
    const amount = Number(event.target.value);
    const preview = document.getElementById("entry-preview");
    if (preview) preview.innerHTML = previewMacros(calculateMacros(state.entryDraft.product, Number.isFinite(amount) && amount > 0 ? amount : 0));
  }
});

document.addEventListener("change", async (event) => {
  if (event.target.id === "selected-date" && event.target.value) {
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
    else if (form.id === "confirm-form") {
      if (state.confirmation?.phrase && new FormData(form).get("phrase") !== state.confirmation.phrase) {
        showToast("Фраза не збігається. Дані не змінено.");
        return;
      }
      await executeConfirmation();
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Не вдалося зберегти зміни.");
  }
});

window.addEventListener("online", render);
window.addEventListener("offline", render);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && modalRoot.innerHTML) closeModal();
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
    state.loadError = error instanceof Error ? error.message : "Помилка запуску.";
    render();
  }
}

start();
