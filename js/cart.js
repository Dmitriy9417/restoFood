/*
 * Корзина (cart.html):
 * состав заказа, изменение количества с пересчётом суммы,
 * итог в валютах по курсу ЦБ РФ, проверка формы оформления и статус заказа.
 */

const FREE_DELIVERY_FROM = 1000;
const DELIVERY_PRICE = 199;
const STATUS_STEP_DELAY_MS = 6000;
const DELIVERY_MINUTES = 45;

const cartSection = document.getElementById("cart");
const cartList = document.getElementById("cart-list");
const cartEmpty = document.getElementById("cart-empty");
const checkoutForm = document.getElementById("checkout-form");
const ratesStatus = document.getElementById("rates-status");
const ratesRetryButton = document.getElementById("rates-retry");
const foreignList = document.getElementById("summary-foreign");

let exchangeRates = null;

/* ---------- Подсчёт ---------- */

/** Позиции корзины вместе с данными блюд. Блюда, которых нет в меню, пропускаются. */
function getCartLines() {
  const cart = loadCart();
  return Object.keys(cart)
    .map(function (id) { return { dish: findDishById(id), quantity: cart[id] }; })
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

function handleCheckoutSubmit(event) {
  event.preventDefault();
  checkoutForm.dataset.submitted = "true";

  if (getCartLines().length === 0) return;
  if (!validateForm(checkoutForm, CHECKOUT_RULES)) return;

  // Отправлять пока некуда (сервер появится в ПР 3) — показываем результат на странице.
  const order = {
    number: Math.floor(1000 + Math.random() * 9000),
    name: checkoutForm.elements.name.value.trim(),
    address: checkoutForm.elements.address.value.trim(),
    exactTime: checkoutForm.elements.time.value === "later" ? checkoutForm.elements.exact_time.value : null,
    total: calculateTotals(getCartLines()).total,
    createdAt: new Date()
  };

  clearCart();
  checkoutForm.reset();
  delete checkoutForm.dataset.submitted;
  cartSection.hidden = true;
  showOrderStatus(order);
}

/* ---------- Статус заказа ---------- */

function formatTime(date) {
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function showOrderStatus(order) {
  const section = document.getElementById("order-status");
  const deliveryAt = order.exactTime ||
    formatTime(new Date(order.createdAt.getTime() + DELIVERY_MINUTES * 60000));

  document.getElementById("order-status-title").textContent = "Статус заказа № " + order.number;
  document.getElementById("order-status-lead").textContent =
    order.name + ", заказ на " + formatRubles(order.total) + " оформлен в " + formatTime(order.createdAt) +
    ". Адрес: " + order.address + ". Ожидаемое время доставки — " + deliveryAt + ".";

  section.hidden = false;
  section.tabIndex = -1;
  section.focus();

  advanceOrderStatus(0);
}

/** Отмечает этап stepIndex текущим, предыдущие — выполненными, и планирует следующий. */
function advanceOrderStatus(stepIndex) {
  const steps = document.querySelectorAll("#status-steps li");
  const now = formatTime(new Date());

  steps.forEach(function (step, index) {
    step.classList.toggle("is-done", index < stepIndex || (index === stepIndex && index === steps.length - 1));
    step.classList.toggle("is-current", index === stepIndex && index < steps.length - 1);
    if (index === stepIndex) {
      step.querySelector("span").textContent = (index === 0 ? "" : "с ") + now;
    }
  });

  if (stepIndex < steps.length - 1) {
    setTimeout(function () { advanceOrderStatus(stepIndex + 1); }, STATUS_STEP_DELAY_MS);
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

  const dish = findDishById(input.dataset.qtyFor);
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

renderCart();
loadRatesForCart();
