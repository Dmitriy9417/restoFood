/*
 * Страница контактов (contacts.html): форма обратной связи.
 * Данные проверяются перед отправкой; сервера пока нет (ПР 3),
 * поэтому результат просто показывается на странице.
 */

const feedbackForm = document.getElementById("feedback-form");
const feedbackSuccess = document.getElementById("feedback-success");
const orderNumberField = document.getElementById("order-number-field");

const TOPIC_NAMES = {
  order: "Вопрос о заказе",
  review: "Отзыв",
  offer: "Предложение"
};

function checkTopic(value) {
  return value ? "" : "Выберите тему, так мы быстрее передадим сообщение нужному сотруднику.";
}

function checkOrderNumber(value, form) {
  if (form.elements.topic.value !== "order") return "";
  if (value === "") return "Укажите номер заказа — он есть в статусе заказа в корзине.";
  if (!/^\d{3,6}$/.test(value)) return "Номер заказа — это от 3 до 6 цифр, например 1024.";
  return "";
}

function checkMessage(value) {
  if (value === "") return "Напишите сообщение.";
  if (value.length < 10) return "Сообщение слишком короткое — опишите подробнее (от 10 символов).";
  if (value.length > 1000) return "Сообщение не длиннее 1000 символов.";
  return "";
}

function checkAgreement(value, form) {
  return form.elements.agree.checked ? "" : "Без согласия мы не сможем ответить на сообщение.";
}

const FEEDBACK_RULES = {
  name: checkName,
  email: checkEmail,
  topic: checkTopic,
  order_number: checkOrderNumber,
  message: checkMessage,
  agree: checkAgreement
};

/** Поле «Номер заказа» нужно только для темы «Вопрос о заказе». */
function toggleOrderNumberField() {
  const needed = feedbackForm.elements.topic.value === "order";
  orderNumberField.hidden = !needed;
  if (!needed) clearFieldError(feedbackForm.elements.order_number);
}

function showFeedbackSuccess() {
  const name = feedbackForm.elements.name.value.trim();
  const email = feedbackForm.elements.email.value.trim();
  const topic = TOPIC_NAMES[feedbackForm.elements.topic.value];

  document.getElementById("feedback-success-title").textContent = "Спасибо, " + name + "!";
  document.getElementById("feedback-success-text").textContent =
    "Ваше сообщение на тему «" + topic + "» принято. Ответим на " + email + " в течение дня.";

  feedbackForm.hidden = true;
  feedbackSuccess.hidden = false;
  feedbackSuccess.focus();
}

async function handleFeedbackSubmit(event) {
  event.preventDefault();
  feedbackForm.dataset.submitted = "true";
  const errorBox = document.getElementById("feedback-error");
  const submit = document.getElementById("feedback-submit");
  hideFormError(errorBox);

  if (!validateForm(feedbackForm, FEEDBACK_RULES)) return;

  const elements = feedbackForm.elements;
  setFormBusy(submit, true, "Отправляем…");
  try {
    // Сообщение сохраняется в базе; сервер ещё раз проверяет все поля
    await apiRequest("/api/feedback", {
      method: "POST",
      body: {
        name: elements.name.value.trim(),
        email: elements.email.value.trim(),
        topic: elements.topic.value,
        order_number: elements.order_number.value.trim(),
        message: elements.message.value.trim(),
        agree: elements.agree.checked
      }
    });
    showFeedbackSuccess();
  } catch (error) {
    showServerErrors(feedbackForm, error, errorBox);
  } finally {
    setFormBusy(submit, false);
  }
}

/** Вошедшему пользователю не нужно вводить имя и почту заново. */
async function prefillFeedbackForm() {
  const user = await getCurrentUser();
  if (!user) return;
  if (!feedbackForm.elements.name.value) feedbackForm.elements.name.value = user.name;
  if (!feedbackForm.elements.email.value) feedbackForm.elements.email.value = user.email;
}

function resetFeedbackForm() {
  feedbackForm.reset();
  delete feedbackForm.dataset.submitted;
  toggleOrderNumberField();
  feedbackForm.elements.message.dispatchEvent(new Event("input")); // обновить счётчик символов
  feedbackSuccess.hidden = true;
  feedbackForm.hidden = false;
  feedbackForm.elements.name.focus();
}

feedbackForm.elements.topic.addEventListener("change", toggleOrderNumberField);
feedbackForm.addEventListener("submit", handleFeedbackSubmit);
document.getElementById("feedback-again").addEventListener("click", resetFeedbackForm);

enableLiveValidation(feedbackForm, FEEDBACK_RULES);
enableCharCounter(feedbackForm.elements.message, document.getElementById("message-counter"));
prefillFeedbackForm();
