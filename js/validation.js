/*
 * Проверка форм перед отправкой.
 * Сообщение об ошибке выводится текстом прямо под полем (не alert),
 * поле подсвечивается и получает aria-invalid для экранных дикторов.
 */

/** Находит (или создаёт) абзац для текста ошибки под полем. */
function getErrorElement(field) {
  const wrapper = field.closest(".form-field") || field.parentElement;
  let error = wrapper.querySelector(".field-error");

  if (!error) {
    error = createElement("p", "field-error");
    error.id = (field.id || field.name) + "-error";
    error.setAttribute("aria-live", "polite");
    wrapper.append(error);
  }
  return error;
}

function showFieldError(field, message) {
  const error = getErrorElement(field);
  error.textContent = message;
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", error.id);
  field.closest(".form-field")?.classList.add("has-error");
}

function clearFieldError(field) {
  const wrapper = field.closest(".form-field") || field.parentElement;
  const error = wrapper.querySelector(".field-error");
  if (error) error.textContent = "";
  field.removeAttribute("aria-invalid");
  wrapper.classList.remove("has-error");
}

/**
 * Проверяет поля формы по набору правил.
 * rules — объект { имяПоля: функция(значение, форма) → текст ошибки или "" }.
 * Возвращает true, если ошибок нет; иначе ставит фокус на первое неверное поле.
 */
function validateForm(form, rules) {
  let firstInvalid = null;

  Object.keys(rules).forEach(function (name) {
    const field = form.elements[name];
    if (!field) return;

    const input = field.length && !field.tagName ? field[0] : field; // группа радиокнопок
    const value = typeof field.value === "string" ? field.value.trim() : "";
    const message = rules[name](value, form);

    if (message) {
      showFieldError(input, message);
      if (!firstInvalid) firstInvalid = input;
    } else {
      clearFieldError(input);
    }
  });

  if (firstInvalid) firstInvalid.focus();
  return firstInvalid === null;
}

/**
 * После первой попытки отправки поле перепроверяется при каждом изменении,
 * чтобы сообщение исчезало сразу, как только пользователь исправил ошибку.
 */
function enableLiveValidation(form, rules) {
  form.addEventListener("input", function (event) {
    if (!form.dataset.submitted) return;
    const name = event.target.name;
    if (!rules[name]) return;

    const field = form.elements[name];
    const input = field.length && !field.tagName ? field[0] : field;
    const value = typeof field.value === "string" ? field.value.trim() : "";
    const message = rules[name](value, form);

    if (message) showFieldError(input, message);
    else clearFieldError(input);
  });
}

/* ---------- Готовые правила ---------- */

const NAME_PATTERN = /^[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё\s-]*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function checkName(value) {
  if (value === "") return "Укажите, как к вам обращаться.";
  if (value.length < 2) return "Имя слишком короткое — нужно хотя бы 2 буквы.";
  if (value.length > 50) return "Имя слишком длинное — не больше 50 символов.";
  if (!NAME_PATTERN.test(value)) return "В имени можно использовать только буквы, пробел и дефис.";
  return "";
}

function checkEmail(value) {
  if (value === "") return "Укажите почту, чтобы мы могли ответить.";
  if (!EMAIL_PATTERN.test(value)) return "Почта указана с ошибкой. Пример: ivan@mail.ru";
  return "";
}

function checkPhone(value) {
  if (value === "") return "Укажите телефон — курьер позвонит перед приездом.";
  const digits = value.replace(/\D/g, "");
  if (!/^[78]\d{10}$/.test(digits)) return "Нужен российский номер из 11 цифр, например +7 912 345-67-89.";
  return "";
}

/** Приводит номер к виду +7 (912) 345-67-89. */
function formatPhone(value) {
  const digits = value.replace(/\D/g, "").replace(/^8/, "7");
  if (digits.length !== 11) return value;
  return "+7 (" + digits.slice(1, 4) + ") " + digits.slice(4, 7) + "-" + digits.slice(7, 9) + "-" + digits.slice(9);
}

/** Счётчик символов под текстовым полем: «12 / 500». */
function enableCharCounter(textarea, counter) {
  const max = Number(textarea.getAttribute("maxlength"));
  function update() {
    counter.textContent = textarea.value.length + " / " + max;
  }
  textarea.addEventListener("input", update);
  update();
}

function checkPassword(value) {
  if (value === "") return "Придумайте пароль.";
  if (value.length < 8) return "Пароль должен быть не короче 8 символов.";
  if (new TextEncoder().encode(value).length > 72) return "Пароль слишком длинный — не больше 72 латинских символов.";
  if (!/[A-Za-zА-Яа-яЁё]/.test(value) || !/\d/.test(value)) return "В пароле должны быть и буквы, и цифры.";
  return "";
}

/* ---------- Ошибки, которые вернул сервер ---------- */

/**
 * Сервер проверяет данные ещё раз. Если он нашёл ошибки в полях,
 * они выводятся под теми же полями, что и ошибки проверки в браузере;
 * общее сообщение — в блоке formError (например, «нет связи с сервером»).
 */
function showServerErrors(form, error, formError) {
  let firstInvalid = null;
  Object.keys(error.fieldErrors || {}).forEach(function (name) {
    const field = form.elements[name];
    if (!field) return;
    const input = field.length && !field.tagName ? field[0] : field;
    showFieldError(input, error.fieldErrors[name]);
    if (!firstInvalid) firstInvalid = input;
  });

  if (formError) {
    formError.textContent = error.message;
    formError.hidden = false;
  }
  if (firstInvalid) firstInvalid.focus();
}

function hideFormError(formError) {
  if (!formError) return;
  formError.textContent = "";
  formError.hidden = true;
}

/** Блокирует кнопку отправки, пока ждём ответа сервера, и меняет её подпись. */
function setFormBusy(button, busy, busyLabel) {
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? busyLabel : button.dataset.label;
}
