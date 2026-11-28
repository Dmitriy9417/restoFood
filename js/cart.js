/*
 * Корзина (cart.html):
 * состав заказа (названия и цены блюд — с сервера), изменение количества
 * с пересчётом суммы, итог в валютах по курсу ЦБ РФ, оформление заказа
 * на сервере (только после входа) и статус заказа из базы.
 */

// Те же правила, что на сервере; окончательную сумму всё равно считает сервер.
const FREE_DELIVERY_FROM = 1000;
const DELIVERY_PRICE = 199;
const STATUS_REFRESH_MS = 10000;

const cartSection = document.getElementById("cart");
const cartList = document.getElementById("cart-list");
const cartEmpty = document.getElementById("cart-empty");
const checkoutForm = document.getElementById("checkout-form");
const ratesStatus = document.getElementById("rates-status");
const ratesRetryButton = document.getElementById("rates-retry");
const foreignList = document.getElementById("summary-foreign");
const cartStatus = document.getElementById("cart-status");
const checkoutGuest = document.getElementById("checkout-guest");
const checkoutError = document.getElementById("checkout-error");
const checkoutSubmit = document.getElementById("checkout-submit");

let exchangeRates = null;
let dishesById = {};   // все блюда меню с сервера: { id: блюдо }
let statusTimer = null;

/* ---------- Подсчёт ---------- */

/** Позиции корзины вместе с данными блюд. Блюда, которых нет в меню, пропускаются. */
function getCartLines() {
  const cart = loadCart();
  return Object.keys(cart)
    .map(function (id) { return { dish: dishesById[id], quantity: cart[id] }; })
    .filter(function (line) { return line.dish && line.quantity > 0; });
}

function calculateTotals(lines) {
  const itemsCount = lines.reduce(function (sum, line) { return sum + line.quantity; }, 0);
  const itemsSum = lines.reduce(function (sum, line) { return sum + line.dish.price * line.quantity; }, 0);
  const delivery = itemsSum === 0 || itemsSum >= FREE_DELIVERY_FROM ? 0 : DELIVERY_PRICE;
  return { itemsCount: itemsCount, itemsSum: itemsSum, delivery: delivery, total: itemsSum + delivery };
}

/* ---------- Список позиций ---------- */

function createCartItem(line) {
  const dish = line.dish;
  const item = createElement("li", "cart-item");
  item.dataset.id = dish.id;

  const image = document.createElement("img");
  image.src = dish.image;
  image.alt = dish.name;
  image.width = 96;
  image.height = 72;

  const info = createElement("div");
  const title = createElement("h3");
  const link = createElement("a", "", dish.name);
  link.href = "dish.html?id=" + dish.id;
  title.append(link);
  info.append(title, createElement("p", "cart-item__unit", formatRubles(dish.price) + " × " + line.quantity + " шт., " + dish.weight));

  const qty = createElement("div", "form-field qty");
  const label = createElement("label", "", "Кол-во");
  label.htmlFor = "qty-" + dish.id;
  const input = document.createElement("input");
  input.type = "number";
  input.id = "qty-" + dish.id;
  input.name = "qty-" + dish.id;
  input.value = line.quantity;
  input.min = 1;
  input.max = MAX_DISH_QUANTITY;
  input.inputMode = "numeric";
  input.dataset.qtyFor = dish.id;
  qty.append(label, input);

  const sum = createElement("p", "cart-item__sum price", formatRubles(dish.price * line.quantity));

  const remove = createElement("button", "cart-item__remove", "✕");
  remove.type = "button";
  remove.dataset.removeId = dish.id;
  remove.setAttribute("aria-label", "Убрать из корзины: " + dish.name);

  item.append(image, info, qty, sum, remove);
  return item;
}

function renderCart() {
  const lines = getCartLines();
  const isEmpty = lines.length === 0;

  cartEmpty.hidden = !isEmpty;
  cartSection.hidden = isEmpty;
  cartList.replaceChildren(...lines.map(createCartItem));
  renderSummary(lines);
}

/** Обновляет одну позицию без перерисовки всего списка (чтобы не терять фокус в поле). */
function updateCartItem(item, dish, quantity) {
  item.querySelector(".cart-item__unit").textContent =
    formatRubles(dish.price) + " × " + quantity + " шт., " + dish.weight;
  item.querySelector(".cart-item__sum").textContent = formatRubles(dish.price * quantity);
}

function checkCartQuantity(input) {
  if (input.validity.badInput || input.value.trim() === "") return "Введите количество.";
  const quantity = Number(input.value);
  if (!Number.isInteger(quantity)) return "Только целое число.";
  if (quantity < 1) return "Минимум 1. Чтобы убрать блюдо, нажмите ✕.";
  if (quantity > MAX_DISH_QUANTITY) return "Не больше " + MAX_DISH_QUANTITY + " шт.";
  return "";
}

/* ---------- Итого ---------- */

function renderSummary(lines) {
  const totals = calculateTotals(lines);

  document.getElementById("summary-items-label").textContent =
    "Блюда (" + totals.itemsCount + " шт.)";
  document.getElementById("summary-items").textContent = formatRubles(totals.itemsSum);
  document.getElementById("summary-delivery").textContent =
    totals.delivery === 0 ? "Бесплатно" : formatRubles(totals.delivery);
  document.getElementById("summary-total").textContent = formatRubles(totals.total);

  const hint = document.getElementById("summary-hint");
  hint.textContent = totals.delivery > 0
    ? "Добавьте блюд ещё на " + formatRubles(FREE_DELIVERY_FROM - totals.itemsSum) + " — и доставка будет бесплатной."
    : "";

  renderForeignTotals(totals.total);
}

/** Сумма к оплате в долларах, евро и юанях — по данным ЦБ РФ. */
function renderForeignTotals(totalRub) {
  foreignList.replaceChildren();
  if (!exchangeRates) return;

  Object.keys(exchangeRates.rates).forEach(function (code) {
    const amount = convertFromRubles(totalRub, exchangeRates.rates[code]);
    foreignList.append(createElement("li", "", "≈ " + formatForeign(amount, code)));
  });
}

async function loadRatesForCart() {
  ratesRetryButton.hidden = true;
  showRatesStatus(ratesStatus, "loading", "Загружаем курсы валют ЦБ РФ…");

  try {
    exchangeRates = await fetchExchangeRates();
    showRatesStatus(ratesStatus, "ready",
      "В валюте по курсу ЦБ РФ на " + formatRatesDate(exchangeRates.date) + ":");
  } catch (error) {
    exchangeRates = null;
    showRatesStatus(ratesStatus, "error",
      error.message + " Сумма показана только в рублях — оформить заказ всё равно можно.");
    ratesRetryButton.hidden = false;
  }
  renderSummary(getCartLines());
}

/* ---------- Форма оформления ---------- */

function checkAddress(value) {
  if (value === "") return "Укажите адрес, куда привезти заказ.";
  if (value.length < 8) return "Адрес слишком короткий. Пример: ул. Садовая, д. 5, кв. 12";
  if (!/\d/.test(value)) return "Добавьте номер дома.";
  return "";
}

function checkDeliveryTime(value, form) {
  if (form.elements.time.value !== "later") return "";
  if (value === "") return "Выберите время доставки.";
  if (value < "11:00" || value > "22:30") return "Доставляем с 11:00 до 22:30.";
  return "";
}

function checkPayment(value) {
  return value ? "" : "Выберите способ оплаты.";
}

function checkComment(value) {
  return value.length > 300 ? "Комментарий не длиннее 300 символов." : "";
}

const CHECKOUT_RULES = {
  name: checkName,
  phone: checkPhone,
  address: checkAddress,
  exact_time: checkDeliveryTime,
  payment: checkPayment,
  comment: checkComment
};

function toggleExactTimeField() {
  const isLater = checkoutForm.elements.time.value === "later";
  document.getElementById("exact-time-field").hidden = !isLater;
  if (!isLater) clearFieldError(checkoutForm.elements.exact_time);
}

/** Поля формы и поля запроса к серверу называются по-разному только для времени доставки. */
const SERVER_FIELD_TO_FORM = { delivery_time: "exact_time" };

function buildOrderRequest() {
  const elements = checkoutForm.elements;
  return {
    items: getCartLines().map(function (line) {
      return { dish_id: line.dish.id, quantity: line.quantity };
    }),
    name: elements.name.value.trim(),
    phone: elements.phone.value.trim(),
    address: elements.address.value.trim(),
    delivery_time: elements.time.value === "later" ? elements.exact_time.value : null,
    payment: elements.payment.value,
    comment: elements.comment.value.trim()
  };
}

async function handleCheckoutSubmit(event) {
  event.preventDefault();
  checkoutForm.dataset.submitted = "true";
  hideFormError(checkoutError);

  if (getCartLines().length === 0) return;
  if (!validateForm(checkoutForm, CHECKOUT_RULES)) return;

  setFormBusy(checkoutSubmit, true, "Отправляем заказ…");
  try {
    const order = await apiRequest("/api/orders", { method: "POST", body: buildOrderRequest() });

    clearCart();
    checkoutForm.reset();
    delete checkoutForm.dataset.submitted;
    cartSection.hidden = true;
    showOrderStatus(order);
  } catch (error) {
    if (error.status === 401) {
      // Сессия закончилась, пока пользователь заполнял форму
      showCheckoutForGuest();
      return;
    }
    const fieldErrors = {};
    Object.keys(error.fieldErrors).forEach(function (name) {
      fieldErrors[SERVER_FIELD_TO_FORM[name] || name] = error.fieldErrors[name];
    });
    error.fieldErrors = fieldErrors;
    showServerErrors(checkoutForm, error, checkoutError);
  } finally {
    setFormBusy(checkoutSubmit, false);
  }
}

function showCheckoutForGuest() {
  checkoutForm.hidden = true;
  checkoutSubmit.hidden = true;
  checkoutGuest.hidden = false;
}

/** Для вошедшего пользователя — форма с его именем и телефоном из профиля. */
function showCheckoutForUser(user) {
  checkoutGuest.hidden = true;
  checkoutForm.hidden = false;
  checkoutSubmit.hidden = false;
  if (!checkoutForm.elements.name.value) checkoutForm.elements.name.value = user.name;
  if (!checkoutForm.elements.phone.value) checkoutForm.elements.phone.value = user.phone;
}

/* ---------- Статус заказа ---------- */

function showOrderStatus(order) {
  const section = document.getElementById("order-status");
  const deliveryAt = order.deliveryTime || formatTime(order.expectedAt);

  document.getElementById("order-status-title").textContent = "Статус заказа № " + order.id;
  document.getElementById("order-status-lead").textContent =
    order.name + ", заказ на " + formatRubles(order.total) + " оформлен в " + formatTime(order.createdAt) +
    ". Адрес: " + order.address + ". Ожидаемое время доставки — " + deliveryAt + ".";
  document.getElementById("status-steps").replaceChildren(createStatusSteps(order));

  if (section.hidden) {
    section.hidden = false;
    section.tabIndex = -1;
    section.focus();
  }

  // Пока заказ не доставлен, раз в несколько секунд спрашиваем у сервера новый статус
  clearTimeout(statusTimer);
  if (order.status !== "delivered") {
    statusTimer = setTimeout(function () { refreshOrderStatus(order.id); }, STATUS_REFRESH_MS);
  }
}

async function refreshOrderStatus(orderId) {
  try {
    showOrderStatus(await apiRequest("/api/orders/" + orderId));
  } catch (error) {
    // Временная ошибка сети — попробуем ещё раз позже
    statusTimer = setTimeout(function () { refreshOrderStatus(orderId); }, STATUS_REFRESH_MS);
  }
}

/* ---------- Обработчики событий ---------- */

cartList.addEventListener("input", function (event) {
  const input = event.target.closest("[data-qty-for]");
  if (!input) return;

  const message = checkCartQuantity(input);
  if (message) {
    showFieldError(input, message);
    return;
  }
  clearFieldError(input);

  const dish = dishesById[input.dataset.qtyFor];
  const quantity = Number(input.value);
  setCartQuantity(dish.id, quantity);
  updateCartItem(input.closest(".cart-item"), dish, quantity);
  renderSummary(getCartLines());
});

cartList.addEventListener("click", function (event) {
  const button = event.target.closest("[data-remove-id]");
  if (!button) return;
  setCartQuantity(Number(button.dataset.removeId), 0);
  renderCart();
});

document.getElementById("cart-clear").addEventListener("click", function () {
  clearCart();
  renderCart();
});

checkoutForm.elements.phone.addEventListener("blur", function () {
  this.value = formatPhone(this.value);
});

checkoutForm.elements.time.addEventListener("change", toggleExactTimeField);
checkoutForm.addEventListener("submit", handleCheckoutSubmit);
ratesRetryButton.addEventListener("click", loadRatesForCart);

enableLiveValidation(checkoutForm, CHECKOUT_RULES);
enableCharCounter(checkoutForm.elements.comment, document.getElementById("comment-counter"));

/* ---------- Запуск ---------- */

async function startCart() {
  showLoadState(cartStatus, "loading", "Загружаем корзину…");
  try {
    const results = await Promise.all([apiRequest("/api/dishes"), getCurrentUser()]);
    dishesById = {};
    results[0].forEach(function (dish) { dishesById[dish.id] = dish; });

    if (results[1]) showCheckoutForUser(results[1]);
    else showCheckoutForGuest();

    showLoadState(cartStatus, "ready", "");
    renderCart();
  } catch (error) {
    showLoadState(cartStatus, "error", "Не удалось загрузить корзину. " + error.message, startCart);
  }
}

startCart();
loadRatesForCart();
