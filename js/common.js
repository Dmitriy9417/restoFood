/*
 * Общие функции для всех страниц:
 * запросы к серверу, вход пользователя в шапке, хранение корзины,
 * форматирование цен и дат, сборка карточки блюда и статуса заказа.
 */

const CART_STORAGE_KEY = "restofood-cart";
const MAX_DISH_QUANTITY = 20;

/* ---------- Запросы к серверу ---------- */

/** Ошибка ответа сервера: текст для пользователя, код ответа и ошибки по полям формы. */
class ApiError extends Error {
  constructor(message, status, fieldErrors) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors || {};
  }
}

/**
 * Запрос к API сервера. Возвращает разобранный JSON,
 * а при ошибке выбрасывает ApiError с понятным текстом.
 * options: { method, body } — body отправляется в формате JSON.
 */
async function apiRequest(path, options) {
  const settings = options || {};
  const init = {
    method: settings.method || "GET",
    headers: { Accept: "application/json" },
    credentials: "same-origin" // cookie сессии отправляется вместе с запросом
  };
  if (settings.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(settings.body);
  }

  let response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    throw new ApiError("Нет связи с сервером. Проверьте подключение и обновите страницу.", 0);
  }

  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }

  if (!response.ok) {
    const message = (data && data.detail) || "Сервер вернул ошибку " + response.status + ".";
    throw new ApiError(message, response.status, data && data.errors);
  }
  return data;
}

/* ---------- Текущий пользователь ---------- */

let currentUserRequest = null;

/** Пользователь, вошедший на сайт, или null для гостя. Запрос выполняется один раз. */
function getCurrentUser() {
  if (!currentUserRequest) {
    currentUserRequest = apiRequest("/api/me")
      .then(function (data) { return data.user; })
      .catch(function () { return null; });
  }
  return currentUserRequest;
}

/** Пункт «Войти» в шапке превращается в «Профиль», если пользователь вошёл. */
async function updateAccountLink() {
  const link = document.querySelector(".main-nav [data-account-link]");
  if (!link) return;

  const user = await getCurrentUser();
  if (user) {
    link.firstChild.textContent = "Профиль";
    link.href = "/account";
    link.title = "Вы вошли как " + user.name;
  }
}

/**
 * Страница для возврата после входа (параметр ?next=cart).
 * Принимаем только имя страницы этого же сайта: ссылка вида ?next=https://чужой-сайт
 * не уведёт пользователя на другой сайт.
 */
function getReturnPage(fallback) {
  const next = new URLSearchParams(location.search).get("next");
  return next && /^[a-z0-9-]+$/.test(next) ? next : fallback;
}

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

/** Время из даты сервера (UTC) по часам пользователя: «14:31» */
function formatTime(isoDate) {
  return new Date(isoDate).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

/** «28 ноября 2026, 14:31» */
function formatDateTime(isoDate) {
  const date = new Date(isoDate);
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) +
    ", " + formatTime(isoDate);
}

/* ---------- Корзина ----------
 * Корзина хранится в localStorage браузера в виде объекта { "id блюда": количество }.
 * Так она не теряется при переходе между страницами. Цены и названия блюд
 * берутся с сервера, а при оформлении сервер ещё раз считает сумму сам.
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
  const cartLink = document.querySelector('.main-nav a[href="/cart"]');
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
 * Карточка блюда.
 * options.variant: "catalog" (по умолчанию) — метки, описание, кнопка «В корзину»;
 *                  "compact" — только название, цена и кнопка;
 *                  "home" — описание, цена и вес, без кнопки (главная страница).
 */
function createDishCard(dish, options) {
  const variant = (options && options.variant) || "catalog";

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
  link.href = "/dish?id=" + dish.id;
  title.append(link);
  body.append(title);

  if (variant === "catalog") body.append(createDishBadges(dish));
  if (variant !== "compact") body.append(createElement("p", "card__desc", dish.desc));

  const footer = createElement("p", "card__footer");
  const price = createElement("span", "price", formatRubles(dish.price));
  price.dataset.rub = dish.price;
  footer.append(price, " ");

  if (variant === "home") {
    footer.append(createElement("span", "card__weight", dish.weight));
  } else {
    const button = createElement("button", "btn btn--small", "В корзину");
    button.type = "button";
    button.dataset.addToCart = dish.id;
    footer.append(button);
  }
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

/**
 * Строка состояния загрузки данных с сервера: «Загружаем…», ошибка с кнопкой «Повторить».
 * onRetry — что сделать по кнопке; без неё кнопки нет.
 */
function showLoadState(element, state, text, onRetry) {
  element.hidden = state === "ready";
  element.className = "load-state is-" + state;
  element.replaceChildren(createElement("span", "", text));
  if (state === "error" && onRetry) {
    const retry = createElement("button", "btn btn--small btn--outline", "Повторить");
    retry.type = "button";
    retry.addEventListener("click", onRetry);
    element.append(" ", retry);
  }
}

/* ---------- Статус заказа ---------- */

const PAYMENT_NAMES = {
  online: "картой онлайн",
  card: "картой курьеру",
  cash: "наличными"
};

/** Этапы заказа по данным сервера: принят → готовится → передан курьеру → доставлен. */
function createStatusSteps(order) {
  const list = createElement("ol", "status-steps");
  order.steps.forEach(function (step, index) {
    const item = createElement("li");
    if (step.state === "done") item.className = "is-done";
    if (step.state === "current") item.className = "is-current";

    let time = "ожидается";
    if (step.time) time = (step.state === "current" && index > 0 ? "с " : "") + formatTime(step.time);
    item.append(createElement("strong", "", step.title), " ", createElement("span", "", time));
    list.append(item);
  });
  return list;
}

updateCartCounter();
updateAccountLink();
