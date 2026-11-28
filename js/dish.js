/*
 * Страница блюда (/dish?id=N, файл dish.html):
 * данные блюда приходят с сервера (GET /api/dishes/N),
 * форма добавляет выбранное количество в корзину.
 */

const DEFAULT_DISH_ID = 1;

/** Номер блюда из адреса страницы; без параметра показываем первое блюдо. */
function getDishIdFromUrl() {
  const id = new URLSearchParams(location.search).get("id");
  return id === null ? DEFAULT_DISH_ID : id;
}

function formatCookTime(minutes) {
  return "около " + minutes + " " + pluralize(minutes, ["минуты", "минут", "минут"]);
}

function formatNumber(value) {
  return String(value).replace(".", ",");
}

function renderDishSpecs(dish) {
  const specs = [
    ["Вес / объём", dish.weight],
    ["Размер", dish.size],
    ["Калорийность", dish.kcal + " ккал на 100 г"],
    ["Белки / жиры / углеводы", [dish.proteins, dish.fats, dish.carbs].map(formatNumber).join(" / ") + " г"],
    ["Время приготовления", formatCookTime(dish.cookMinutes)]
  ];

  const list = document.getElementById("dish-specs");
  list.replaceChildren();
  specs.forEach(function (spec) {
    if (!spec[1]) return; // например, размер есть не у всех блюд
    list.append(createElement("dt", "", spec[0]), createElement("dd", "", spec[1]));
  });
}

function renderDish(dish) {
  document.title = dish.name + " — RestoFood";
  document.getElementById("crumb-dish").textContent = dish.name;
  document.getElementById("dish-name").textContent = dish.name;
  document.getElementById("dish-lead").textContent = dish.lead;
  document.getElementById("dish-price").textContent = formatRubles(dish.price);
  document.getElementById("dish-tags").replaceWith(createDishBadges(dish));

  const image = document.getElementById("dish-image");
  image.src = dish.image;
  image.alt = dish.alt;

  renderDishSpecs(dish);

  const ingredients = document.getElementById("dish-ingredients");
  ingredients.replaceChildren(...dish.ingredients.map(function (item) {
    return createElement("li", "", item);
  }));

  const related = document.getElementById("dish-related");
  related.replaceChildren(...dish.related.map(function (relatedDish) {
    return createDishCard(relatedDish, { variant: "compact" });
  }));
  enableAddToCartButtons(related);
  document.getElementById("buy-form").hidden = false;
}

/**
 * Вместо блюда — сообщение: блюда нет (404) или сервер недоступен.
 * Во втором случае есть кнопка «Повторить».
 */
function renderDishMessage(title, text, onRetry) {
  document.title = title + " — RestoFood";
  document.getElementById("crumb-dish").textContent = title;
  document.getElementById("dish-related-section").hidden = true;

  const message = createElement("section", "empty-state");
  message.id = "dish";
  message.append(createElement("h1", "", title), createElement("p", "", text));

  if (onRetry) {
    const retry = createElement("button", "btn", "Повторить");
    retry.type = "button";
    retry.addEventListener("click", function () { location.reload(); });
    message.append(retry);
  } else {
    const link = createElement("a", "btn", "Открыть меню");
    link.href = "/catalog";
    message.append(link);
  }
  document.getElementById("dish").replaceWith(message);
}

/* ---------- Форма «Добавить в корзину» ---------- */

function checkQuantity(value) {
  if (value === "") return "Укажите количество.";
  const quantity = Number(value);
  if (!Number.isInteger(quantity)) return "Количество должно быть целым числом.";
  if (quantity < 1) return "Нужно хотя бы 1 блюдо.";
  if (quantity > MAX_DISH_QUANTITY) return "За один раз можно заказать не больше " + MAX_DISH_QUANTITY + " шт.";
  return "";
}

function enableBuyForm(dish) {
  const form = document.getElementById("buy-form");
  const success = document.getElementById("buy-success");
  const rules = { qty: checkQuantity };

  enableLiveValidation(form, rules);

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    form.dataset.submitted = "true";
    success.hidden = true;

    if (form.elements.qty.validity.badInput) {
      showFieldError(form.elements.qty, "Введите число, например 2.");
      return;
    }
    if (!validateForm(form, rules)) return;

    const quantity = Number(form.elements.qty.value);
    addToCart(dish.id, quantity);

    success.replaceChildren(
      "Добавлено в корзину: " + quantity + " шт. ",
      Object.assign(createElement("a", "", "Перейти в корзину"), { href: "/cart" })
    );
    success.hidden = false;
  });
}

/* ---------- Запуск ---------- */

async function loadDish() {
  const id = getDishIdFromUrl();
  if (!/^\d+$/.test(id)) {
    renderDishMessage("Такого блюда нет в меню", "В ссылке ошибка: номер блюда должен быть числом.");
    return;
  }

  try {
    const dish = await apiRequest("/api/dishes/" + id);
    renderDish(dish);
    enableBuyForm(dish);
  } catch (error) {
    if (error.status === 404) {
      renderDishMessage("Такого блюда нет в меню",
        "Возможно, ссылка устарела или в ней опечатка. Загляните в меню — там все наши блюда.");
    } else {
      renderDishMessage("Не удалось загрузить блюдо", error.message, true);
    }
  }
}

loadDish();
