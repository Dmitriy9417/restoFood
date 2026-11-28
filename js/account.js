/*
 * Личный кабинет (account.html): профиль и заказы текущего пользователя.
 * Сервер отдаёт только заказы того, кто вошёл; гостя отправляем на страницу входа.
 */

const ORDERS_REFRESH_MS = 15000;

const accountStatus = document.getElementById("account-status");
const accountBlock = document.getElementById("account");
const ordersList = document.getElementById("orders-list");
const ordersEmpty = document.getElementById("orders-empty");

let ordersTimer = null;

function renderProfile(user) {
  document.getElementById("profile-name").textContent = user.name;
  document.getElementById("profile-email").textContent = user.email;
  document.getElementById("profile-phone").textContent = user.phone || "не указан";
  document.getElementById("profile-created").textContent =
    new Date(user.createdAt).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function createOrderCard(order) {
  const card = createElement("article", "order-card");

  const header = createElement("header", "order-card__header");
  header.append(
    createElement("h3", "", "Заказ № " + order.id),
    createElement("span", "order-card__status order-card__status--" + order.status, order.statusTitle)
  );

  const meta = createElement("p", "order-card__meta",
    formatDateTime(order.createdAt) + " · " + order.address + " · оплата " + PAYMENT_NAMES[order.payment] +
    (order.deliveryTime ? " · ко времени " + order.deliveryTime : ""));

  const items = createElement("ul", "order-card__items");
  order.items.forEach(function (item) {
    const line = createElement("li");
    const link = createElement("a", "", item.name);
    link.href = "dish.html?id=" + item.dishId;
    line.append(link, " × " + item.quantity, createElement("span", "", formatRubles(item.sum)));
    items.append(line);
  });

  const total = createElement("p", "order-card__total",
    "Доставка: " + (order.deliveryPrice === 0 ? "бесплатно" : formatRubles(order.deliveryPrice)) + " · ");
  total.append(createElement("strong", "", "Итого " + formatRubles(order.total)));

  card.append(header, meta, items, total);
  if (order.comment) card.append(createElement("p", "field-hint", "Комментарий: " + order.comment));
  if (order.status !== "delivered") card.append(createStatusSteps(order));
  return card;
}

async function loadOrders() {
  clearTimeout(ordersTimer);
  try {
    const orders = await apiRequest("/api/orders");
    ordersEmpty.hidden = orders.length > 0;
    ordersList.replaceChildren(...orders.map(createOrderCard));

    // Пока есть недоставленные заказы, обновляем их статус
    if (orders.some(function (order) { return order.status !== "delivered"; })) {
      ordersTimer = setTimeout(loadOrders, ORDERS_REFRESH_MS);
    }
  } catch (error) {
    if (error.status === 401) {
      location.href = "login.html?next=account.html";
      return;
    }
    const message = createElement("p", "load-state is-error");
    showLoadState(message, "error", "Не удалось загрузить заказы. " + error.message, loadOrders);
    ordersList.replaceChildren(message);
  }
}

async function logout() {
  const button = document.getElementById("logout");
  button.disabled = true;
  try {
    await apiRequest("/api/logout", { method: "POST" });
    location.href = "index.html";
  } catch (error) {
    button.disabled = false;
    showLoadState(accountStatus, "error", "Не удалось выйти. " + error.message);
  }
}

async function startAccount() {
  showLoadState(accountStatus, "loading", "Загружаем данные…");
  let user;
  try {
    user = (await apiRequest("/api/me")).user;
  } catch (error) {
    showLoadState(accountStatus, "error", "Не удалось загрузить данные. " + error.message, startAccount);
    return;
  }

  if (!user) {
    location.href = "login.html?next=account.html";
    return;
  }

  renderProfile(user);
  showLoadState(accountStatus, "ready", "");
  accountBlock.hidden = false;
  loadOrders();
}

document.getElementById("logout").addEventListener("click", logout);
startAccount();
