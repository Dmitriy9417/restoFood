/*
 * Страница блюда (dish.html?id=N):
 * заполняет страницу данными выбранного блюда и добавляет его в корзину.
 */

const DEFAULT_DISH_ID = 1;

/** Номер блюда из адреса страницы; без параметра показываем первое блюдо. */
function getDishIdFromUrl() {
  const id = new URLSearchParams(location.search).get("id");
  return id === null ? DEFAULT_DISH_ID : id;
}

function renderDishSpecs(dish) {
  const specs = [
    ["Вес / объём", dish.weight],
    ["Размер", dish.size],
    ["Калорийность", dish.kcal + " ккал на 100 г"],
    ["Белки / жиры / углеводы", dish.bju + " г"],
    ["Время приготовления", dish.cookTime]
  ];

  const list = document.getElementById("dish-specs");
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
  dish.ingredients.forEach(function (item) {
    ingredients.append(createElement("li", "", item));
  });

  const related = document.getElementById("dish-related");
  dish.related.map(findDishById).forEach(function (relatedDish) {
    related.append(createDishCard(relatedDish, { compact: true }));
  });
  enableAddToCartButtons(related);
}

/** Если блюда с таким номером нет — понятное сообщение вместо пустой страницы. */
function renderDishNotFound() {
  document.title = "Блюдо не найдено — RestoFood";
  document.getElementById("crumb-dish").textContent = "Блюдо не найдено";
  document.getElementById("dish-related-section").remove();

  const message = createElement("section", "empty-state");
  const link = createElement("a", "btn", "Открыть меню");
  link.href = "catalog.html";
  message.append(
    createElement("h1", "", "Такого блюда нет в меню"),
    createElement("p", "", "Возможно, ссылка устарела или в ней опечатка. Загляните в меню — там все наши блюда."),
    link
  );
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
      Object.assign(createElement("a", "", "Перейти в корзину"), { href: "cart.html" })
    );
    success.hidden = false;
  });
}

/* ---------- Запуск ---------- */

const currentDish = findDishById(getDishIdFromUrl());

if (currentDish) {
  renderDish(currentDish);
  enableBuyForm(currentDish);
} else {
  renderDishNotFound();
}
