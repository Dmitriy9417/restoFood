/*
 * Общие функции для всех страниц:
 * хранение корзины, счётчик в меню, форматирование цен и сборка карточки блюда.
 */

const CART_STORAGE_KEY = "restofood-cart";
const MAX_DISH_QUANTITY = 20;

/* ---------- Форматирование ---------- */

/** 1290 → «1 290 ₽» */
function formatRubles(amount) {
  return amount.toLocaleString("ru-RU") + " ₽";
}

/** Склонение: pluralize(3, ["позиция", "позиции", "позиций"]) → «позиции» */
function pluralize(count, forms) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

/* ---------- Корзина ----------
 * Корзина хранится в localStorage браузера в виде объекта { "id блюда": количество }.
 * Так она не теряется при переходе между страницами.
 */

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_STORAGE_KEY));
    return saved && typeof saved === "object" ? saved : {};
  } catch (error) {
    return {};
  }
}

function saveCart(cart) {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch (error) {
    // Хранилище может быть недоступно (приватный режим) — корзина просто не запомнится.
  }
  updateCartCounter();
}

function addToCart(dishId, quantity) {
  const cart = loadCart();
  const current = cart[dishId] || 0;
  cart[dishId] = Math.min(current + quantity, MAX_DISH_QUANTITY);
  saveCart(cart);
}

function setCartQuantity(dishId, quantity) {
  const cart = loadCart();
  if (quantity <= 0) {
    delete cart[dishId];
  } else {
    cart[dishId] = Math.min(quantity, MAX_DISH_QUANTITY);
  }
  saveCart(cart);
}

function clearCart() {
  saveCart({});
}

function countCartItems(cart) {
  return Object.values(cart).reduce(function (sum, qty) { return sum + qty; }, 0);
}

/** Показывает число блюд рядом с пунктом «Корзина» в шапке. */
function updateCartCounter() {
  const cartLink = document.querySelector('.main-nav a[href="cart.html"]');
  if (!cartLink) return;

  let counter = cartLink.querySelector(".nav-count");
  const total = countCartItems(loadCart());

  if (total === 0) {
    if (counter) counter.remove();
    return;
  }
  if (!counter) {
    counter = document.createElement("span");
    counter.className = "nav-count";
    cartLink.append(" ", counter);
  }
  counter.textContent = total;
  counter.setAttribute("aria-label", total + " " + pluralize(total, ["блюдо", "блюда", "блюд"]) + " в корзине");
}

/* ---------- Сборка элементов страницы ---------- */

/** Короткий помощник: создаёт элемент с классом и текстом. */
function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function createDishBadges(dish) {
  const tags = createElement("p", "card__tags");
  tags.append(createElement("span", "badge", dish.badge));
  if (dish.veg) tags.append(" ", createElement("span", "badge badge--veg", "Вегетарианское"));
  if (dish.spicy) tags.append(" ", createElement("span", "badge badge--hot", "Острое"));
  return tags;
}

/**
 * Карточка блюда для каталога и блока «С этим часто заказывают».
 * options.compact — без описания и меток.
 */
function createDishCard(dish, options) {
  const compact = options && options.compact;

  const card = createElement("article", "card");
  card.dataset.id = dish.id;

  const image = document.createElement("img");
  image.src = dish.image;
  image.alt = dish.alt;
  image.width = 400;
  image.height = 300;
  image.loading = "lazy";

  const body = createElement("div", "card__body");

  const title = createElement("h3", "card__title");
  const link = createElement("a", "", dish.name);
  link.href = "dish.html?id=" + dish.id;
  title.append(link);
  body.append(title);

  if (!compact) {
    body.append(createDishBadges(dish));
    body.append(createElement("p", "card__desc", dish.desc));
  }

  const footer = createElement("p", "card__footer");
  const price = createElement("span", "price", formatRubles(dish.price));
  price.dataset.rub = dish.price;
  const button = createElement("button", "btn btn--small", "В корзину");
  button.type = "button";
  button.dataset.addToCart = dish.id;
  footer.append(price, " ", button);
  body.append(footer);

  card.append(image, body);
  return card;
}

/**
 * Кнопки «В корзину» внутри контейнера: добавляют блюдо
 * и на пару секунд меняют подпись на «Добавлено».
 */
function enableAddToCartButtons(container) {
  container.addEventListener("click", function (event) {
    const button = event.target.closest("[data-add-to-cart]");
    if (!button) return;

    addToCart(Number(button.dataset.addToCart), 1);
    showAddedFeedback(button);
  });
}

function showAddedFeedback(button) {
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.textContent = "Добавлено ✓";
  button.classList.add("is-added");

  clearTimeout(button.feedbackTimer);
  button.feedbackTimer = setTimeout(function () {
    button.textContent = button.dataset.label;
    button.classList.remove("is-added");
  }, 1500);
}

updateCartCounter();
