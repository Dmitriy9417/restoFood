/*
 * Страница меню (catalog.html):
 * фильтры, поиск и сортировка без перезагрузки страницы,
 * добавление в корзину и цены в другой валюте по курсу ЦБ РФ.
 */

const MAX_FILTER_PRICE = 100000;

const filtersForm = document.getElementById("filters-form");
const sortSelect = document.getElementById("sort");
const currencySelect = document.getElementById("currency");
const catalogGrid = document.getElementById("catalog-grid");
const catalogCount = document.getElementById("catalog-count");
const emptyState = document.getElementById("catalog-empty");
const ratesStatus = document.getElementById("rates-status");
const ratesRetryButton = document.getElementById("rates-retry");

let exchangeRates = null; // заполняется после ответа сервера ЦБ
let searchTimer = null;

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

/** Собирает условия фильтрации из формы. */
function readFilters() {
  const elements = filtersForm.elements;
  const priceIsValid = validatePriceRange();

  return {
    query: elements.q.value.trim().toLowerCase(),
    category: elements.category.value,
    // Если цена введена с ошибкой, фильтр по цене не применяется, остальные — работают.
    minPrice: priceIsValid && elements.price_min.value !== "" ? Number(elements.price_min.value) : null,
    maxPrice: priceIsValid && elements.price_max.value !== "" ? Number(elements.price_max.value) : null,
    vegOnly: elements.veg.checked,
    spicyOnly: elements.hot.checked
  };
}

function dishMatchesFilters(dish, filters) {
  if (filters.query && !dish.name.toLowerCase().includes(filters.query)) return false;
  if (filters.category && dish.category !== filters.category) return false;
  if (filters.minPrice !== null && dish.price < filters.minPrice) return false;
  if (filters.maxPrice !== null && dish.price > filters.maxPrice) return false;
  if (filters.vegOnly && !dish.veg) return false;
  if (filters.spicyOnly && !dish.spicy) return false;
  return true;
}

function sortDishes(dishes, sortMode) {
  const sorted = dishes.slice();
  if (sortMode === "price-asc") sorted.sort(function (a, b) { return a.price - b.price; });
  if (sortMode === "price-desc") sorted.sort(function (a, b) { return b.price - a.price; });
  if (sortMode === "name") sorted.sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); });
  // "popular" — порядок как в DISHES (по популярности)
  return sorted;
}

/* ---------- Вывод карточек ---------- */

function renderCatalog() {
  const filters = readFilters();
  const visibleDishes = sortDishes(
    DISHES.filter(function (dish) { return dishMatchesFilters(dish, filters); }),
    sortSelect.value
  );

  catalogGrid.replaceChildren(...visibleDishes.map(function (dish) { return createDishCard(dish); }));

  catalogCount.textContent = "(" + visibleDishes.length + ")";
  emptyState.hidden = visibleDishes.length > 0;
  showForeignPrices();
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
  event.preventDefault(); // отправлять некуда — фильтруем прямо на странице
  renderCatalog();
});

filtersForm.addEventListener("input", function (event) {
  if (event.target.name === "q") {
    // Поиск — с небольшой задержкой, чтобы не перерисовывать на каждую букву
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderCatalog, 250);
  } else {
    renderCatalog();
  }
});

filtersForm.addEventListener("reset", function () {
  // Событие reset приходит до очистки полей, поэтому перерисовываем в следующем такте
  setTimeout(renderCatalog);
});

sortSelect.addEventListener("change", renderCatalog);
currencySelect.addEventListener("change", showForeignPrices);
ratesRetryButton.addEventListener("click", loadRatesForCatalog);
document.getElementById("catalog-empty-reset").addEventListener("click", resetFilters);

enableAddToCartButtons(catalogGrid);

/* ---------- Запуск ---------- */

// Категорию можно передать в адресе: catalog.html?category=asia
const startCategory = new URLSearchParams(location.search).get("category");
if (startCategory && CATEGORY_NAMES[startCategory]) {
  filtersForm.elements.category.value = startCategory;
}

renderCatalog();
loadRatesForCatalog();
