export const DEFAULT_GOAL_MODE = "surplus";
export const DEFAULT_GOAL_PERCENT = 10;
export const GOAL_MODES = Object.freeze(["deficit", "maintenance", "surplus"]);
export const ACTIVITY_FACTORS = Object.freeze([1.2, 1.35, 1.5, 1.65, 1.8]);

export function defaultAppSettings() {
  return {
    targetKcal: null,
    language: "uk",
    mode: DEFAULT_GOAL_MODE,
    goalPercent: DEFAULT_GOAL_PERCENT,
    manualMaintenanceKcal: null,
    calculatedMaintenanceKcal: null,
    calculatedTargetKcal: null,
    calculator: {
      sex: null,
      age: null,
      heightCm: null,
      weightKg: null,
      activityLevel: null,
      strengthWorkoutsPerWeek: null,
    },
  };
}

export const SEED_PRODUCTS = Object.freeze([
  Object.freeze({ id: "seed-rice-dry", name: "Рис сухий", kcalPer100: 350, proteinPer100: 8, fatPer100: 0.7, carbsPer100: 77.5, sourceNote: "Оцінка з попереднього чату; звірити з етикеткою." }),
  Object.freeze({ id: "seed-chicken-thigh", name: "Стегно куряче", kcalPer100: 120, proteinPer100: 20, fatPer100: 4, carbsPer100: 0, sourceNote: "Оцінка з попереднього чату; звірити з етикеткою." }),
  Object.freeze({ id: "seed-white-chocolate-lidl", name: "Білий шоколад Lidl", kcalPer100: 539, proteinPer100: 7.2, fatPer100: 30, carbsPer100: 59.7, sourceNote: "Оцінка з попереднього чату; не підтверджена етикеткою." }),
  Object.freeze({ id: "seed-turkey-mince", name: "Фарш індички 7%", kcalPer100: 150, proteinPer100: 19, fatPer100: 7, carbsPer100: 0, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-big-mac", name: "Big Mac", kcalPer100: 257, proteinPer100: 12, fatPer100: 14, carbsPer100: 20, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-milka-biscoff", name: "Milka Biscoff", kcalPer100: 550, proteinPer100: 7, fatPer100: 32, carbsPer100: 58, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-mivina", name: "Мівіна, суха", kcalPer100: 460, proteinPer100: 9, fatPer100: 19, carbsPer100: 64, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-baguette", name: "Багет Kornbageta Billa", kcalPer100: 270, proteinPer100: 9, fatPer100: 2.5, carbsPer100: 52, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-hot-dog", name: "Хот-дог Kaufland", kcalPer100: 280, proteinPer100: 10, fatPer100: 23, carbsPer100: 5, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-pelmeni", name: "Пельмені свинина-яловичина", kcalPer100: 250, proteinPer100: 12, fatPer100: 15, carbsPer100: 18, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-peanut-butter", name: "Арахісова паста", kcalPer100: 590, proteinPer100: 25, fatPer100: 50, carbsPer100: 20, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-chocolate-generic", name: "Шоколад, загальний", kcalPer100: 540, proteinPer100: 6, fatPer100: 33, carbsPer100: 56, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-pasta-dry", name: "Макарони, сухі", kcalPer100: 350, proteinPer100: 12, fatPer100: 1.5, carbsPer100: 71, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
  Object.freeze({ id: "seed-chicken-breast", name: "Філе куряче", kcalPer100: 120, proteinPer100: 23, fatPer100: 2, carbsPer100: 0, sourceNote: "Усереднена оцінка для старту; перевірити упаковку." }),
]);

export function calculateMacros(product, grams) {
  const amount = Number(grams);
  if (!product || !Number.isFinite(amount) || amount < 0) throw new TypeError("Потрібен продукт і невід’ємна кількість грамів.");
  return {
    kcal: Number(product.kcalPer100 || 0) * amount / 100,
    protein: Number(product.proteinPer100 || 0) * amount / 100,
    fat: Number(product.fatPer100 || 0) * amount / 100,
    carbs: Number(product.carbsPer100 || 0) * amount / 100,
  };
}

export function totalMacros(entries) {
  return entries.reduce((total, entry) => {
    const macros = calculateMacros(entry.snapshot, entry.grams);
    total.kcal += macros.kcal;
    total.protein += macros.protein;
    total.fat += macros.fat;
    total.carbs += macros.carbs;
    return total;
  }, { kcal: 0, protein: 0, fat: 0, carbs: 0 });
}

export function targetDifference(kcal, target) {
  return target === null || target === undefined || target === "" ? null : Number(kcal) - Number(target);
}

export function effectiveMaintenanceKcal(settings = {}) {
  const manual = optionalNumber(settings.manualMaintenanceKcal);
  return manual ?? optionalNumber(settings.calculatedMaintenanceKcal);
}

export function createDaySnapshot(date, settings = {}) {
  const maintenanceKcal = effectiveMaintenanceKcal(settings);
  return {
    date: String(date),
    mode: GOAL_MODES.includes(settings.mode) ? settings.mode : DEFAULT_GOAL_MODE,
    targetKcal: optionalNumber(settings.targetKcal),
    maintenanceKcal,
    maintenanceLowKcal: maintenanceKcal === null ? null : maintenanceKcal * 0.95,
    maintenanceHighKcal: maintenanceKcal === null ? null : maintenanceKcal * 1.05,
  };
}

export function goalStatus(kcal, planOrTarget, hasEntries = true) {
  if (!hasEntries) return "?";
  const plan = planOrTarget && typeof planOrTarget === "object"
    ? planOrTarget
    : { mode: DEFAULT_GOAL_MODE, targetKcal: planOrTarget };
  const mode = GOAL_MODES.includes(plan.mode) ? plan.mode : DEFAULT_GOAL_MODE;
  if (mode === "maintenance") {
    const maintenance = optionalNumber(plan.maintenanceKcal)
      ?? effectiveMaintenanceKcal(plan);
    const low = optionalNumber(plan.maintenanceLowKcal) ?? (maintenance === null ? null : maintenance * 0.95);
    const high = optionalNumber(plan.maintenanceHighKcal) ?? (maintenance === null ? null : maintenance * 1.05);
    if (low === null || high === null) return "?";
    return Number(kcal) >= low && Number(kcal) <= high ? "+" : "-";
  }
  const difference = targetDifference(kcal, plan.targetKcal);
  if (difference === null) return "?";
  if (mode === "deficit") return difference <= 0 ? "+" : "-";
  return difference >= 0 ? "+" : "-";
}

export function calculateBmr(profile = {}) {
  const age = optionalNumber(profile.age);
  const height = optionalNumber(profile.heightCm);
  const weight = optionalNumber(profile.weightKg);
  if (!Number.isInteger(age) || age <= 0 || height === null || height <= 0 || weight === null || weight <= 0) return null;
  if (profile.sex !== "male" && profile.sex !== "female") return null;
  return 10 * weight + 6.25 * height - 5 * age + (profile.sex === "male" ? 5 : -161);
}

export function calculateCaloriePlan(profile = {}, settings = {}) {
  const bmr = calculateBmr(profile);
  const level = Number(profile.activityLevel);
  const workouts = optionalNumber(profile.strengthWorkoutsPerWeek);
  const factor = Number.isInteger(level) && level >= 1 && level <= ACTIVITY_FACTORS.length ? ACTIVITY_FACTORS[level - 1] : null;
  const completeActivityProfile = bmr !== null && factor !== null && Number.isInteger(workouts) && workouts >= 0 && workouts <= 7;
  const calculatedMaintenanceKcal = completeActivityProfile ? Math.round(bmr * factor + 30 * workouts) : null;
  const manualMaintenanceKcal = optionalNumber(settings.manualMaintenanceKcal);
  const maintenanceKcal = manualMaintenanceKcal ?? calculatedMaintenanceKcal;
  if (maintenanceKcal === null) return null;
  const mode = GOAL_MODES.includes(settings.mode) ? settings.mode : DEFAULT_GOAL_MODE;
  const percent = Number.isInteger(Number(settings.goalPercent)) && Number(settings.goalPercent) >= 5 && Number(settings.goalPercent) <= 20
    ? Number(settings.goalPercent)
    : DEFAULT_GOAL_PERCENT;
  const multiplier = mode === "deficit" ? 1 - percent / 100 : mode === "surplus" ? 1 + percent / 100 : 1;
  const calculatedTargetKcal = Math.round(maintenanceKcal * multiplier);
  const weightKg = optionalNumber(profile.weightKg);
  const proteinGrams = weightKg === null ? null : 2 * weightKg;
  const fatGrams = weightKg === null ? null : weightKg;
  const carbsGrams = weightKg === null ? null : Math.round((calculatedTargetKcal - proteinGrams * 4 - fatGrams * 9) / 4);
  return {
    bmrKcal: bmr,
    calculatedMaintenanceKcal,
    maintenanceKcal,
    calculatedTargetKcal,
    proteinGrams,
    fatGrams,
    carbsGrams,
    mode,
    goalPercent: percent,
  };
}

export function deriveDailyTarget(profile = {}, settings = {}) {
  const plan = calculateCaloriePlan(profile, settings);
  if (plan) return plan.calculatedTargetKcal;
  const maintenanceKcal = effectiveMaintenanceKcal(settings);
  if (maintenanceKcal === null) return null;
  return calculateCaloriePlan({}, { ...settings, manualMaintenanceKcal: maintenanceKcal })?.calculatedTargetKcal ?? null;
}

export function previousSevenDateKeys(todayKey) {
  const date = new Date(`${todayKey}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== todayKey) return [];
  const days = [];
  for (let offset = 7; offset >= 1; offset -= 1) {
    const day = new Date(date);
    day.setUTCDate(day.getUTCDate() - offset);
    days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

export function weeklyEnergyStatus(averageKcal, maintenanceKcal) {
  const maintenance = optionalNumber(maintenanceKcal);
  if (maintenance === null || maintenance <= 0) return "insufficient";
  if (Number(averageKcal) < maintenance * 0.95) return "deficit";
  if (Number(averageKcal) > maintenance * 1.05) return "surplus";
  return "maintenance";
}

export function summarizePreviousSevenDays(entries, todayKey, settings = {}) {
  const dates = previousSevenDateKeys(todayKey);
  const byDate = new Map(dates.map((date) => [date, []]));
  for (const entry of entries) if (byDate.has(entry.date)) byDate.get(entry.date).push(entry);
  const totals = dates.map((date) => ({ date, entries: byDate.get(date), totals: totalMacros(byDate.get(date)) }));
  const complete = totals.every((day) => day.entries.length > 0);
  if (!complete) return { dates, totals, complete: false, zeroCalorieDay: false, averages: null, indicator: "?", status: "insufficient" };

  const sums = totals.reduce((sum, day) => ({
    kcal: sum.kcal + day.totals.kcal,
    protein: sum.protein + day.totals.protein,
    fat: sum.fat + day.totals.fat,
    carbs: sum.carbs + day.totals.carbs,
  }), { kcal: 0, protein: 0, fat: 0, carbs: 0 });
  const averages = Object.fromEntries(Object.entries(sums).map(([key, value]) => [key, value / 7]));
  const zeroCalorieDay = totals.some((day) => day.totals.kcal === 0);
  const maintenanceKcal = effectiveMaintenanceKcal(settings);
  return {
    dates,
    totals,
    complete: true,
    zeroCalorieDay,
    averages,
    indicator: zeroCalorieDay ? "?" : goalStatus(averages.kcal, { ...settings, maintenanceKcal }, true),
    status: zeroCalorieDay ? "insufficient" : weeklyEnergyStatus(averages.kcal, maintenanceKcal),
  };
}

function optionalNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseLocalizedNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value ?? "").trim();
  if (!text || !/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text)) return null;
  const number = Number(text.replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

export function snapshotForProduct(product) {
  return {
    name: String(product.name || ""),
    kcalPer100: Number(product.kcalPer100 || 0),
    proteinPer100: Number(product.proteinPer100 || 0),
    fatPer100: Number(product.fatPer100 || 0),
    carbsPer100: Number(product.carbsPer100 || 0),
  };
}

export function validateBackup(payload) {
  const problems = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { ok: false, problems: ["Файл має містити JSON-об’єкт."] };
  if (payload.app !== "kbzhv-local-tracker" || payload.version !== 2) problems.push("Невідома версія резервної копії.");
  if (!Array.isArray(payload.products) || !Array.isArray(payload.entries) || !Array.isArray(payload.daySnapshots) || !payload.settings || typeof payload.settings !== "object" || Array.isArray(payload.settings)) {
    problems.push("У резервній копії бракує продуктів, журналу, знімків днів або налаштувань.");
  }
  if (problems.length) return { ok: false, problems };
  const ids = new Set();
  const names = new Set();
  for (const product of payload.products) {
    if (!product || typeof product !== "object" || Array.isArray(product)) {
      problems.push("У базі є некоректний продукт.");
      break;
    }
    const key = String(product?.name || "").trim().toLocaleLowerCase("uk");
    if (typeof product.id !== "string" || !product.id || !key || ids.has(product.id) || names.has(key)) {
      problems.push("У базі є продукт без назви або з повторним ID чи назвою.");
      break;
    }
    ids.add(product.id);
    names.add(key);
    for (const field of ["kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"]) {
      if (typeof product[field] !== "number" || !Number.isFinite(product[field]) || product[field] < 0) {
        problems.push(`Некоректне значення поля ${field} у продукті «${product.name}».`);
        break;
      }
    }
  }
  const productIds = new Set(payload.products.map((product) => product?.id).filter((id) => typeof id === "string"));
  const entryIds = new Set();
  const entryDates = new Set();
  for (const entry of payload.entries) {
    const date = String(entry?.date || "");
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || typeof entry.id !== "string" || !entry.id || entryIds.has(entry.id) || !isDateKey(date)) {
      problems.push("У журналі є запис із некоректним ID або датою.");
      break;
    }
    entryIds.add(entry.id);
    entryDates.add(date);
    if (typeof entry.grams !== "number" || !Number.isFinite(entry.grams) || entry.grams <= 0 || !entry.snapshot || typeof entry.snapshot !== "object" || Array.isArray(entry.snapshot) || typeof entry.snapshot.name !== "string" || !entry.snapshot.name.trim()) {
      problems.push(`Некоректна кількість або знімок продукту в записі ${entry.id}.`);
      break;
    }
    if (["kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"].some((field) => typeof entry.snapshot[field] !== "number" || !Number.isFinite(entry.snapshot[field]) || entry.snapshot[field] < 0)) {
      problems.push(`Некоректні харчові значення в записі ${entry.id}.`);
      break;
    }
    if (entry.productId !== null && (typeof entry.productId !== "string" || !productIds.has(entry.productId))) {
      problems.push(`Запис ${entry.id} посилається на відсутній продукт.`);
      break;
    }
    if (entry.createdAt !== undefined && (typeof entry.createdAt !== "number" || !Number.isFinite(entry.createdAt))) problems.push(`Некоректна дата створення запису ${entry.id}.`);
    if (entry.updatedAt !== undefined && (typeof entry.updatedAt !== "number" || !Number.isFinite(entry.updatedAt))) problems.push(`Некоректна дата оновлення запису ${entry.id}.`);
  }
  const snapshots = new Map();
  for (const snapshot of payload.daySnapshots) {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) || !isDateKey(String(snapshot.date || "")) || snapshots.has(snapshot.date) || !GOAL_MODES.includes(snapshot.mode)) {
      problems.push("Є некоректний або повторний знімок параметрів дня.");
      break;
    }
    snapshots.set(snapshot.date, snapshot);
    for (const field of ["targetKcal", "maintenanceKcal", "maintenanceLowKcal", "maintenanceHighKcal"]) {
      if (!Object.hasOwn(snapshot, field) || (snapshot[field] !== null && (typeof snapshot[field] !== "number" || !Number.isFinite(snapshot[field]) || snapshot[field] < 0))) {
        problems.push(`Некоректне значення ${field} у знімку за ${snapshot.date}.`);
        break;
      }
    }
    const maintenance = snapshot.maintenanceKcal;
    if (maintenance === null) {
      if (snapshot.maintenanceLowKcal !== null || snapshot.maintenanceHighKcal !== null) problems.push(`Межі підтримки не збігаються у знімку за ${snapshot.date}.`);
    } else if (Math.abs(snapshot.maintenanceLowKcal - maintenance * 0.95) > 1e-8 || Math.abs(snapshot.maintenanceHighKcal - maintenance * 1.05) > 1e-8) {
      problems.push(`Межі підтримки не збігаються у знімку за ${snapshot.date}.`);
    }
  }
  if (snapshots.size !== entryDates.size || [...entryDates].some((date) => !snapshots.has(date))) problems.push("Для кожної дати із записами потрібен один знімок параметрів.");

  const settings = payload.settings;
  for (const field of ["targetKcal", "calculatedTargetKcal"]) {
    if (!Object.hasOwn(settings, field) || (settings[field] !== null && (typeof settings[field] !== "number" || !Number.isFinite(settings[field]) || settings[field] < 0))) problems.push(`Ціль калорій ${field} має бути невід’ємним числом або порожнім значенням.`);
  }
  for (const field of ["manualMaintenanceKcal", "calculatedMaintenanceKcal"]) {
    if (!Object.hasOwn(settings, field) || (settings[field] !== null && (typeof settings[field] !== "number" || !Number.isFinite(settings[field]) || settings[field] < 0))) problems.push(`Некоректне значення підтримки ${field}.`);
  }
  if (!GOAL_MODES.includes(settings.mode)) problems.push("Режим денної цілі невідомий.");
  if (!Number.isInteger(settings.goalPercent) || settings.goalPercent < 5 || settings.goalPercent > 20) problems.push("Відсоток цілі має бути цілим числом від 5 до 20.");
  if (!["uk", "en"].includes(settings.language)) problems.push("Мова в налаштуваннях резервної копії невідома.");
  const calculator = settings.calculator;
  if (!calculator || typeof calculator !== "object" || Array.isArray(calculator)) {
    problems.push("У резервній копії бракує параметрів калькулятора.");
  } else {
    for (const field of ["sex", "age", "heightCm", "weightKg", "activityLevel", "strengthWorkoutsPerWeek"]) {
      if (!Object.hasOwn(calculator, field)) problems.push(`У профілі калькулятора бракує поля ${field}.`);
    }
    if (calculator.sex !== null && !["male", "female"].includes(calculator.sex)) problems.push("Стать у параметрах калькулятора невідома.");
    for (const field of ["age", "heightCm", "weightKg"]) {
      if (calculator[field] !== null && (typeof calculator[field] !== "number" || !Number.isFinite(calculator[field]) || calculator[field] <= 0)) problems.push(`Некоректне поле ${field} у параметрах калькулятора.`);
    }
    if (calculator.age !== null && !Number.isInteger(calculator.age)) problems.push("Вік має бути цілим числом.");
    if (calculator.activityLevel !== null && (!Number.isInteger(calculator.activityLevel) || calculator.activityLevel < 1 || calculator.activityLevel > 5)) problems.push("Рівень активності має бути від 1 до 5 або порожнім.");
    if (calculator.strengthWorkoutsPerWeek !== null && (!Number.isInteger(calculator.strengthWorkoutsPerWeek) || calculator.strengthWorkoutsPerWeek < 0 || calculator.strengthWorkoutsPerWeek > 7)) problems.push("Кількість силових тренувань має бути від 0 до 7 або порожньою.");
  }
  return { ok: problems.length === 0, problems, data: payload };
}

function isDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsedDate = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value;
}
