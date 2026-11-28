/*
 * Страница меню (catalog.html):
 * блюда и категории приходят с сервера; фильтры, поиск и сортировка
 * передаются серверу параметрами запроса, страница не перезагружается.
 * Цены в другой валюте — по курсу ЦБ РФ.
 */

const MAX_FILTER_PRICE = 100000;

const filtersForm = document.getElementById("filters-form");
const sortSelect = document.getElementById("sort");
const currencySelect = document.getElementById("currency");
const catalogGrid = document.getElementById("catalog-grid");
const catalogCount = document.getElementById("catalog-count");
const catalogStatus = document.getElementById("catalog-status");
const emptyState = document.getElementById("catalog-empty");
const ratesStatus = document.getElementById("rates-status");
const ratesRetryButton = document.getElementById("rates-retry");

let exchangeRates = null; // заполняется после ответа сервера ЦБ
let searchTimer = null;
let lastRequestId = 0;    // номер последнего запроса меню: устаревшие ответы игнорируются

/* ---------- Фильтр: чтение и проверка формы ---------- */

/**
 * Проверяет поля цены. Ошибка показывается под полями «от / до».
 * Возвращает true, если диапазон цен задан корректно (или не задан).
 */
function validatePriceRange() {
  const minInput = filtersForm.elements.price_min;
  const maxInput = filtersForm.elements.price_max;
  const min = minInput.value.trim();
  const max = maxInput.value.trim();

  let message = "";
  let invalidInput = null;

  if (minInput.validity.badInput || (min !== "" && Number(min) < 0)) {
    message = "Цена «от» должна быть числом не меньше 0.";
    invalidInput = minInput;
  } else if (maxInput.validity.badInput || (max !== "" && Number(max) < 0)) {
    message = "Цена «до» должна быть числом не меньше 0.";
    invalidInput = maxInput;
  } else if (Number(min) > MAX_FILTER_PRICE || Number(max) > MAX_FILTER_PRICE) {
    message = "Слишком большая цена — укажите не больше " + formatRubles(MAX_FILTER_PRICE) + ".";
    invalidInput = Number(min) > MAX_FILTER_PRICE ? minInput : maxInput;
  } else if (min !== "" && max !== "" && Number(min) > Number(max)) {
    message = "Цена «от» не может быть больше цены «до».";
    invalidInput = maxInput;
  }

  [minInput, maxInput].forEach(clearFieldError);
  if (invalidInput) showFieldError(invalidInput, message);
  return !invalidInput;
}

/** Собирает условия фильтрации из формы в параметры запроса к серверу. */
function buildDishesQuery() {
  const elements = filtersForm.elements;
  const params = new URLSearchParams();
  const query = elements.q.value.trim();

  if (query) params.set("q", query);
  if (elements.category.value) params.set("category", elements.category.value);
  // Если цена введена с ошибкой, фильтр по цене не применяется, остальные — работают.
  if (validatePriceRange()) {
    if (elements.price_min.value !== "") params.set("min_price", elements.price_min.value);
    if (elements.price_max.value !== "") params.set("max_price", elements.price_max.value);
  }
  if (elements.veg.checked) params.set("veg", "true");
  if (elements.hot.checked) params.set("spicy", "true");
  params.set("sort", sortSelect.value);
  return params;
}

/* ---------- Загрузка и вывод карточек ---------- */

async function loadCatalog() {
  const requestId = ++lastRequestId;
  showLoadState(catalogStatus, "loading", "Загружаем меню…");
  catalogGrid.setAttribute("aria-busy", "true");

  try {
    const dishes = await apiRequest("/api/dishes?" + buildDishesQuery());
    if (requestId !== lastRequestId) return; // пока ждали ответ, пользователь изменил фильтры
    renderCatalog(dishes);
    showLoadState(catalogStatus, "ready", "");
  } catch (error) {
    if (requestId !== lastRequestId) return;
    showLoadState(catalogStatus, "error", "Не удалось загрузить меню. " + error.message, loadCatalog);
  } finally {
    if (requestId === lastRequestId) catalogGrid.removeAttribute("aria-busy");
  }
}

function renderCatalog(dishes) {
  catalogGrid.replaceChildren(...dishes.map(function (dish) { return createDishCard(dish); }));
  catalogCount.textContent = "(" + dishes.length + ")";
  emptyState.hidden = dishes.length > 0;
  showForeignPrices();
}

/** Список категорий в фильтре тоже берётся из базы. */
async function loadCategories() {
  const select = filtersForm.elements.category;
  try {
    const categories = await apiRequest("/api/categories");
    categories.forEach(function (category) {
      const option = createElement("option", "", category.name);
      option.value = category.id;
      select.append(option);
    });
  } catch (error) {
    // Без списка категорий меню всё равно работает: остаётся вариант «Все блюда».
  }
}

function resetFilters() {
  filtersForm.reset(); // дальше сработает обработчик события reset
}

/* ---------- Цены в валюте (внешний API) ---------- */

/** Под каждой ценой в рублях дописывает цену в выбранной валюте. */
function showForeignPrices() {
  const code = currencySelect.value;

  catalogGrid.querySelectorAll(".price[data-rub]").forEach(function (priceElement) {
    let foreign = priceElement.querySelector(".price__foreign");

    if (!code || !exchangeRates) {
      if (foreign) foreign.remove();
      return;
    }
    if (!foreign) {
      foreign = createElement("span", "price__foreign");
      priceElement.append(foreign);
    }
    const amount = convertFromRubles(Number(priceElement.dataset.rub), exchangeRates.rates[code]);
    foreign.textContent = "≈ " + formatForeign(amount, code);
  });
}

async function loadRatesForCatalog() {
  currencySelect.disabled = true;
  ratesRetryButton.hidden = true;
  showRatesStatus(ratesStatus, "loading", "Загружаем курсы валют ЦБ РФ…");

  try {
    exchangeRates = await fetchExchangeRates();
    currencySelect.disabled = false;
    showRatesStatus(ratesStatus, "ready",
      "Курсы ЦБ РФ на " + formatRatesDate(exchangeRates.date) + ": " +
      Object.keys(exchangeRates.rates).map(function (code) {
        return "1 " + CURRENCIES[code].symbol + " = " + exchangeRates.rates[code].toFixed(2).replace(".", ",") + " ₽";
      }).join(" · "));
  } catch (error) {
    exchangeRates = null;
    currencySelect.value = "";
    showRatesStatus(ratesStatus, "error",
      error.message + " Цены показаны в рублях, меню и корзина работают как обычно.");
    ratesRetryButton.hidden = false;
  }
  showForeignPrices();
}

/* ---------- Обработчики событий ---------- */

filtersForm.addEventListener("submit", function (event) {
  event.preventDefault(); // страницу не перезагружаем — запрашиваем данные у сервера
  loadCatalog();
});

filtersForm.addEventListener("input", function (event) {
  if (event.target.name === "q") {
    // Поиск — с небольшой задержкой, чтобы не перерисовывать на каждую букву
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadCatalog, 300);
  } else {
    loadCatalog();
  }
});

filtersForm.addEventListener("reset", function () {
  // Событие reset приходит до очистки полей, поэтому перерисовываем в следующем такте
  setTimeout(loadCatalog);
});

sortSelect.addEventListener("change", loadCatalog);
currencySelect.addEventListener("change", showForeignPrices);
ratesRetryButton.addEventListener("click", loadRatesForCatalog);
document.getElementById("catalog-empty-reset").addEventListener("click", resetFilters);

enableAddToCartButtons(catalogGrid);

/* ---------- Запуск ---------- */

async function startCatalog() {
  await loadCategories();
  // Категорию можно передать в адресе: catalog.html?category=asia
  const startCategory = new URLSearchParams(location.search).get("category");
  const select = filtersForm.elements.category;
  if (startCategory && select.querySelector('option[value="' + CSS.escape(startCategory) + '"]')) {
    select.value = startCategory;
  }
  loadCatalog();
}

startCatalog();
loadRatesForCatalog();
