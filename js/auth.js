/*
 * Вход (login.html) и регистрация (register.html).
 * Данные проверяются в браузере, затем отправляются на сервер,
 * который проверяет их ещё раз, хранит пароль только в виде хеша
 * и ставит cookie сессии. После успеха — переход на страницу из ?next=
 * (например, обратно в корзину) или в личный кабинет.
 */

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const returnPage = getReturnPage("account.html");

function goToReturnPage() {
  location.href = returnPage;
}

/** Ссылка «Зарегистрируйтесь / Войдите» сохраняет страницу, куда вернуться. */
function keepReturnPage(link) {
  if (link && returnPage !== "account.html") link.href += "?next=" + encodeURIComponent(returnPage);
}

/* ---------- Вход ---------- */

const LOGIN_RULES = {
  email: function (value) { return value === "" ? "Укажите почту." : ""; },
  password: function (value) { return value === "" ? "Введите пароль." : ""; }
};

async function handleLoginSubmit(event) {
  event.preventDefault();
  loginForm.dataset.submitted = "true";
  const errorBox = document.getElementById("login-error");
  const submit = document.getElementById("login-submit");
  hideFormError(errorBox);

  if (!validateForm(loginForm, LOGIN_RULES)) return;

  setFormBusy(submit, true, "Входим…");
  try {
    await apiRequest("/api/login", {
      method: "POST",
      body: { email: loginForm.elements.email.value.trim(), password: loginForm.elements.password.value }
    });
    goToReturnPage();
  } catch (error) {
    loginForm.elements.password.value = "";
    showServerErrors(loginForm, error, errorBox);
    setFormBusy(submit, false);
  }
}

/* ---------- Регистрация ---------- */

function checkOptionalPhone(value) {
  return value === "" ? "" : checkPhone(value);
}

function checkPasswordRepeat(value, form) {
  if (value === "") return "Повторите пароль.";
  return value === form.elements.password.value ? "" : "Пароли не совпадают.";
}

const REGISTER_RULES = {
  name: checkName,
  email: checkEmail,
  phone: checkOptionalPhone,
  password: checkPassword,
  password2: checkPasswordRepeat
};

async function handleRegisterSubmit(event) {
  event.preventDefault();
  registerForm.dataset.submitted = "true";
  const errorBox = document.getElementById("register-error");
  const submit = document.getElementById("register-submit");
  hideFormError(errorBox);

  if (!validateForm(registerForm, REGISTER_RULES)) return;

  const elements = registerForm.elements;
  setFormBusy(submit, true, "Регистрируем…");
  try {
    // Повтор пароля нужен только для проверки в браузере, на сервер он не отправляется
    await apiRequest("/api/register", {
      method: "POST",
      body: {
        name: elements.name.value.trim(),
        email: elements.email.value.trim(),
        phone: elements.phone.value.trim(),
        password: elements.password.value
      }
    });
    goToReturnPage();
  } catch (error) {
    showServerErrors(registerForm, error, errorBox);
    setFormBusy(submit, false);
  }
}

/* ---------- Запуск ---------- */

async function startAuthPage() {
  // Уже вошли — форма не нужна
  if (await getCurrentUser()) {
    goToReturnPage();
    return;
  }

  if (loginForm) {
    keepReturnPage(document.getElementById("register-link"));
    enableLiveValidation(loginForm, LOGIN_RULES);
    loginForm.addEventListener("submit", handleLoginSubmit);
  }

  if (registerForm) {
    keepReturnPage(document.getElementById("login-link"));
    enableLiveValidation(registerForm, REGISTER_RULES);
    registerForm.elements.phone.addEventListener("blur", function () {
      if (this.value.trim()) this.value = formatPhone(this.value);
    });
    registerForm.addEventListener("submit", handleRegisterSubmit);
  }
}

startAuthPage();
