/*
 * Внешний источник данных: курсы валют ЦБ РФ (https://www.cbr-xml-daily.ru).
 * Ключ не нужен, ответ — JSON. Запрос асинхронный (fetch),
 * долгий ответ обрывается по тайм-ауту, все ошибки сети перехватываются.
 */

const RATES_URL = "https://www.cbr-xml-daily.ru/daily_json.js";
const RATES_TIMEOUT_MS = 8000;

/** Валюты, в которых можно посмотреть цены. */
const CURRENCIES = {
  USD: { symbol: "$", name: "доллары США" },
  EUR: { symbol: "€", name: "евро" },
  CNY: { symbol: "¥", name: "китайские юани" }
};

/**
 * Загружает курсы. Возвращает Promise с объектом
 * { date: Date, rates: { USD: рублей за 1 доллар, ... } }.
 * При любой проблеме Promise отклоняется с понятным текстом ошибки.
 */
async function fetchExchangeRates() {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, RATES_TIMEOUT_MS);

  let response;
  try {
    // no-store: всегда идём в сеть, иначе при отключённой сети браузер отдал бы старый ответ из кэша
    response = await fetch(RATES_URL, { signal: controller.signal, cache: "no-store" });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Сервер курсов валют долго не отвечает.");
    }
    throw new Error("Нет связи с сервером курсов валют. Проверьте подключение к интернету.");
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new Error("Сервер курсов валют вернул ошибку " + response.status + ".");
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error("Сервер курсов валют прислал данные в неожиданном формате.");
  }

  const rates = {};
  Object.keys(CURRENCIES).forEach(function (code) {
    const valute = data.Valute && data.Valute[code];
    if (valute) rates[code] = valute.Value / valute.Nominal;
  });

  if (Object.keys(rates).length === 0) {
    throw new Error("В ответе сервера нет нужных курсов валют.");
  }

  return { date: new Date(data.Date), rates: rates };
}

/** Переводит рубли в валюту: convertFromRubles(590, 90.5) → 6.52 */
function convertFromRubles(amountRub, ratePerUnit) {
  return amountRub / ratePerUnit;
}

/** 6.519 и "USD" → «6,52 $» */
function formatForeign(amount, code) {
  return amount.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
    " " + CURRENCIES[code].symbol;
}

function formatRatesDate(date) {
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

/**
 * Состояние блока с курсами: загрузка, ошибка или готово.
 * statusElement — абзац, куда пишется текст; retryButton — кнопка «Повторить».
 */
function showRatesStatus(statusElement, state, text) {
  statusElement.textContent = text;
  statusElement.classList.remove("is-loading", "is-error", "is-ready");
  statusElement.classList.add("is-" + state);
  statusElement.setAttribute("aria-busy", state === "loading" ? "true" : "false");
}
