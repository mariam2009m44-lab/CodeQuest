/* The feedback form on the contact page.
   Posts to the platform's own worker endpoint. No cookie, no third party, and
   nothing is kept in the browser: the note is sent and stored on the platform. */
(function () {
  "use strict";

  var form = document.getElementById("feedbackForm");
  if (!form) return;

  var ENDPOINT = "https://codequest.mariam2009m44.workers.dev/api/feedback";
  var status = document.getElementById("fbStatus");
  var button = form.querySelector(".fb-submit");
  var messageField = form.querySelector("#fbMessage");
  var scale = document.getElementById("fbScale");
  var shownAt = Date.now();

  var TEXT = {
    rating: "اختر تقييمك من ١٠ أولًا.",
    message: "اكتب رسالتك في خانة الرسالة.",
    sending: "جارٍ الإرسال…",
    sent: "وصلت رسالتك. شكرًا لك، سنقرأها.",
    failed: "لم تُرسل الرسالة. تحقّق من اتصالك وحاول مرة أخرى.",
    rate: "وصلتنا رسائل كثيرة من هذا الجهاز اليوم. حاول غدًا."
  };

  function say(text, state) {
    if (!status) return;
    status.textContent = text || "";
    if (state) status.setAttribute("data-state", state);
    else status.removeAttribute("data-state");
  }

  function chosenRating() {
    var picked = form.querySelector('input[name="rating"]:checked');
    return picked ? Number(picked.value) : 0;
  }

  function valueOf(selector) {
    var field = form.querySelector(selector);
    return field && typeof field.value === "string" ? field.value.trim() : "";
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();

    var rating = chosenRating();
    if (!rating) {
      say(TEXT.rating, "error");
      if (scale) scale.scrollIntoView({ block: "center" });
      return;
    }
    var message = valueOf("#fbMessage");
    if (message.length < 10) {
      say(TEXT.message, "error");
      if (messageField) messageField.focus();
      return;
    }

    var kindField = form.querySelector('input[name="kind"]:checked');
    var payload = {
      kind: kindField ? kindField.value : "problem",
      rating: rating,
      message: message,
      name: valueOf("#fbName"),
      contact: valueOf("#fbContact"),
      page: location.pathname,
      lang: "ar",
      website: valueOf("#fbWebsite"),
      elapsedMs: Date.now() - shownAt
    };

    say(TEXT.sending, "sending");
    if (button) button.disabled = true;

    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (response) {
        return response
          .json()
          .catch(function () { return {}; })
          .then(function (data) { return { status: response.status, ok: response.ok, data: data }; });
      })
      .then(function (result) {
        if (result.ok && result.data && result.data.success) {
          form.reset();
          shownAt = Date.now();
          say(TEXT.sent, "ok");
          return;
        }
        if (result.status === 429) {
          say(TEXT.rate, "error");
          return;
        }
        say(TEXT.failed, "error");
      })
      .catch(function () {
        say(TEXT.failed, "error");
      })
      .then(function () {
        if (button) button.disabled = false;
      });
  });
})();
