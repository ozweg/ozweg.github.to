export const DEFAULT_CALORIE_TARGET = 4000;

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

export function goalStatus(kcal, target, hasEntries = true) {
  if (!hasEntries) return "";
  const difference = targetDifference(kcal, target);
  if (difference === null) return "";
  return difference >= 0 ? "+" : "-";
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
  if (payload.app !== "kbzhv-local-tracker" || payload.version !== 1) problems.push("Невідома версія резервної копії.");
  if (!Array.isArray(payload.products) || !Array.isArray(payload.entries) || !payload.settings || typeof payload.settings !== "object") {
    problems.push("У резервній копії бракує продуктів, журналу або налаштувань.");
  }
  if (problems.length) return { ok: false, problems };
  const ids = new Set();
  const names = new Set();
  for (const product of payload.products) {
    if (!product || typeof product !== "object") {
      problems.push("У базі є некоректний продукт.");
      break;
    }
    const key = String(product?.name || "").trim().toLocaleLowerCase("uk");
    if (typeof product.id !== "string" || !key || ids.has(product.id) || names.has(key)) {
      problems.push("У базі є продукт без назви або з повторним ID чи назвою.");
      break;
    }
    ids.add(product.id);
    names.add(key);
    for (const field of ["kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"]) {
      if (!Number.isFinite(Number(product[field])) || Number(product[field]) < 0) {
        problems.push(`Некоректне значення поля ${field} у продукті «${product.name}».`);
        break;
      }
    }
  }
  const productIds = new Set(payload.products.map((product) => product?.id).filter(Boolean));
  const entryIds = new Set();
  for (const entry of payload.entries) {
    const date = String(entry?.date || "");
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`) : null;
    const validDate = parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date;
    if (!entry || typeof entry.id !== "string" || entryIds.has(entry.id) || !validDate) {
      problems.push("У журналі є запис із некоректним ID або датою.");
      break;
    }
    entryIds.add(entry.id);
    if (!Number.isFinite(Number(entry.grams)) || Number(entry.grams) <= 0 || !entry.snapshot || typeof entry.snapshot.name !== "string") {
      problems.push(`Некоректна кількість або знімок продукту в записі ${entry.id}.`);
      break;
    }
    if (["kcalPer100", "proteinPer100", "fatPer100", "carbsPer100"].some((field) => !Number.isFinite(Number(entry.snapshot[field])) || Number(entry.snapshot[field]) < 0)) {
      problems.push(`Некоректні харчові значення в записі ${entry.id}.`);
      break;
    }
    if (entry.productId && !productIds.has(entry.productId) && !entry.snapshot.name) {
      problems.push(`Запис ${entry.id} не має продукту або збережених даних продукту.`);
      break;
    }
  }
  const target = payload.settings.targetKcal;
  if (target !== null && target !== undefined && target !== "" && (!Number.isFinite(Number(target)) || Number(target) < 0)) {
    problems.push("Ціль калорій має бути невід’ємним числом або порожнім значенням.");
  }
  if (payload.settings.language !== undefined && !["uk", "en"].includes(payload.settings.language)) {
    problems.push("Мова в налаштуваннях резервної копії невідома.");
  }
  return { ok: problems.length === 0, problems, data: payload };
}
