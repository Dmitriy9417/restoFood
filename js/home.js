/*
 * Главная страница (index.html): «Хиты недели» — шесть самых популярных блюд с сервера.
 */

const HITS_COUNT = 6;

const hitsGrid = document.getElementById("hits-grid");
const hitsStatus = document.getElementById("hits-status");

async function loadHits() {
  showLoadState(hitsStatus, "loading", "Загружаем популярные блюда…");
  try {
    const dishes = await apiRequest("/api/dishes?sort=popular&limit=" + HITS_COUNT);
    hitsGrid.replaceChildren(...dishes.map(function (dish) {
      return createDishCard(dish, { variant: "home" });
    }));
    showLoadState(hitsStatus, "ready", "");
  } catch (error) {
    showLoadState(hitsStatus, "error", "Не удалось загрузить блюда. " + error.message, loadHits);
  }
}

loadHits();
