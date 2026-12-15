
import {
  loginUser,
  registerUser,
  resetPassword,
  signInWithGoogle,
  completeGoogleRedirect,
  googleRedirectReturned,
  authError
} from "./auth.js";

const form =
  document.getElementById("loginForm") ||
  document.getElementById("signupForm");

if (!form) {
  console.error("لم يتم العثور على نموذج تسجيل الدخول أو إنشاء الحساب.");
} else {
  const isSignup = form.id === "signupForm";
  const themeButton = document.getElementById("authThemeToggle");

  function syncAuthThemeControl() {
    if (!themeButton) return;
    const dark = document.documentElement.dataset.theme !== "light";
    const icon = themeButton.querySelector("i");
    const nextLabel = dark ? "المظهر الفاتح" : "المظهر الداكن";
    themeButton.setAttribute("aria-label", `التبديل إلى ${nextLabel}`);
    themeButton.title = `التبديل إلى ${nextLabel}`;
    if (icon) icon.className = dark ? "ri-sun-line" : "ri-moon-line";
  }

  themeButton?.addEventListener("click", () => {
    if (window.CodyTheme?.toggle) window.CodyTheme.toggle();
    syncAuthThemeControl();
  });
  document.addEventListener("cq:themechange", syncAuthThemeControl);
  syncAuthThemeControl();
  const submitButton = form.querySelector('[type="submit"]');
  const googleButton = document.getElementById("googleSignIn");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const nameInput = document.getElementById("name");
  const params = new URLSearchParams(window.location.search);

  const sibling = document.querySelector(
    isSignup ? 'a[href="login.html"]' : 'a[href="signup.html"]'
  );

  // A visitor sent here from a page that needs an account may not have one yet:
  // the heading says both ways in instead of assuming a returning learner.
  if (!isSignup && params.has("next")) {
    const heading = document.getElementById("authHeading");
    if (heading) heading.textContent = "سجّل دخولك أو أنشئ حسابًا";
  }

  if (sibling && params.has("next")) {
    const target = new URL(sibling.href);
    target.searchParams.set("next", params.get("next"));
    sibling.href = target.href;
  }

  const allowedPages = new Set([
    "dashboard.html",
    "languages.html",
    "levels.html",
    "lecture.html",
    "playground.html",
    "profile.html",
    "games.html",
    "game-quiz.html",
    "game-memory.html",
    "game-image-puzzle.html",
    "game-build.html",
    "game-bug.html",
    "game-match.html",
    "game-speed.html",
    "game-3d.html",
    "projects.html",
    "avatar.html",
    "progress.html",
    "shop.html",
    "store.html",
    "leaderboard.html",
    "settings.html",
    "python-welcome.html",
    "python-chapters.html",
    "python-lesson.html",
    "python-exam.html",
    "python-projects.html",
    "java-chapters.html",
    "java-lessons.html",
    "lang-intro.html",
    "vr-lab.html",
    "studio.html",
    "parent.html",
    "achievements.html",
    "competitions.html",
    "course-path.html",
    "learning.html",
    "instructor-portal.html",
    "academy-registration.html",
    "academy-admin.html",
    "academy-community.html",
    "academy-hub.html",
    "placement.html",
    "live-academy.html",
    "live-classroom.html"
  ]);

  function getNextPage() {
    const raw = params.get("next") || "dashboard.html";

    try {
      const url = new URL(raw, window.location.origin);
      const page = url.pathname.split("/").pop();

      if (
        url.origin === window.location.origin &&
        allowedPages.has(page)
      ) {
        return `${page}${url.search}${url.hash}`;
      }
    } catch (error) {
      console.warn("Invalid redirect destination:", error);
    }

    return "dashboard.html";
  }

  if (nameInput) {
    nameInput.autocomplete = "nickname";
    nameInput.maxLength = 50;
    nameInput.required = true;
  }

  if (emailInput) {
    emailInput.autocomplete = "email";
    emailInput.maxLength = 254;
    emailInput.required = true;
  }

  if (passwordInput) {
    passwordInput.autocomplete = isSignup
      ? "new-password"
      : "current-password";
    passwordInput.required = true;
  }

  const message = document.createElement("p");
  message.className = "auth-message";
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");

  form.noValidate = true;
  form.insertAdjacentElement("afterend", message);

  function displayMessage(text, isError = false) {
    message.replaceChildren(document.createTextNode(text));
    message.classList.toggle("is-error", Boolean(isError) && Boolean(text));
    message.classList.toggle("is-success", Boolean(text) && !isError);
    message.setAttribute("role", isError ? "alert" : "status");
  }

  const FIELD_LABELS = {
    name: "اسم العرض",
    email: "البريد الإلكتروني",
    password: "كلمة المرور"
  };

  const validateFields = () => {
    for (const input of [nameInput, emailInput, passwordInput]) {
      if (!input) continue;
      const text = fieldMessage(input);
      if (!text) {
        input.removeAttribute("aria-invalid");
        input.classList.remove("is-invalid");
        continue;
      }
      input.setAttribute("aria-invalid", "true");
      input.classList.add("is-invalid");
      displayMessage(text, true);
      try {
        input.focus();
      } catch {
        /* focus is best effort */
      }
      return false;
    }
    // Under-18 accounts need a guardian's consent: the box must be ticked before the account is created.
    const consent = isSignup ? form.querySelector('input[name="guardianConsent"]') : null;
    if (consent && !consent.checked) {
      consent.setAttribute("aria-invalid", "true");
      displayMessage("لازم تأكيد إقرار ولي الأمر قبل إنشاء الحساب.", true);
      try { consent.focus(); } catch { /* focus is best effort */ }
      return false;
    }
    if (consent) consent.removeAttribute("aria-invalid");
    return true;
  };

  function fieldMessage(input) {
    const label = FIELD_LABELS[input.id] || "هذا الحقل";
    const validity = input.validity || {};
    if (validity.valueMissing) {
      return input.id === "password"
        ? "اكتب كلمة المرور."
        : `اكتب ${label}.`;
    }
    if (validity.typeMismatch) {
      return "اكتب بريدًا إلكترونيًا صحيحًا، مثل example@email.com.";
    }
    if (validity.tooShort) {
      return input.id === "password"
        ? "كلمة المرور لازم تكون 6 أحرف على الأقل."
        : `${label} لازم يكون ${input.minLength} أحرف على الأقل.`;
    }
    if (validity.tooLong) {
      return `${label} أطول من الحد المسموح.`;
    }
    if (validity.patternMismatch || validity.badInput) {
      return `صيغة ${label} غير صحيحة.`;
    }
    if (validity.rangeUnderflow || validity.rangeOverflow || validity.stepMismatch) {
      return `قيمة ${label} غير صحيحة.`;
    }
    return input.checkValidity() ? "" : `راجع ${label}.`;
  }

  for (const input of [nameInput, emailInput, passwordInput]) {
    if (!input) continue;
    input.addEventListener("input", () => {
      if (input.validity?.valid !== false) {
        input.removeAttribute("aria-invalid");
        input.classList.remove("is-invalid");
      }
      if (message.classList.contains("is-error") && !message.querySelector("a")) {
        displayMessage("");
      }
    });
  }

  function displayExistingAccountMessage() {
    displayMessage(
      "هذا البريد الإلكتروني مسجّل بالفعل. لا حاجة إلى إنشاء حساب آخر؛ انتقل إلى تسجيل الدخول. إذا لم تتذكر كلمة المرور، استخدم خيار «نسيت كلمة المرور؟» هناك.",
      true
    );

    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.flexWrap = "wrap";
    actions.style.gap = "12px";
    actions.style.marginTop = "10px";

    const loginLink = document.createElement("a");
    const targetLogin=new URL("login.html",location.href);
    if(params.has("next"))targetLogin.searchParams.set("next",getNextPage());
    loginLink.href = targetLogin.href;
    loginLink.textContent = "الانتقال إلى تسجيل الدخول";
    loginLink.style.fontWeight = "800";
    loginLink.style.color = "#4f46e5";

    actions.append(loginLink);
    message.append(actions);
  }

  const SIGNIN_CREDENTIAL_CODES = new Set([
    "auth/invalid-credential",
    "auth/invalid-login-credentials",
    "auth/user-not-found",
    "auth/wrong-password"
  ]);

  function getErrorMessage(error) {
    const code = typeof error?.code === "string"
      ? ` (رمز الخطأ: ${error.code})`
      : "";

    if (error?.accountCreated) {
      if (error.profileStage === "auth-profile") {
        return `تم إنشاء حساب الدخول، لكن تعذر حفظ اسم العرض في Firebase Authentication. لا تنشئ حسابًا آخر؛ سجّل الدخول، ويمكن إعادة ضبط اسم العرض لاحقًا. ${code}`;
      }

      const stage = error.profileStage === "read"
        ? "قراءة ملف التعلّم"
        : "حفظ ملف التعلّم";

      return `تم إنشاء حساب الدخول بالفعل، لكن تعذرت ${stage} في Firestore. لا تنشئ حسابًا آخر؛ سجّل الدخول مرة أخرى. إذا استمرت المشكلة، يجب مراجعة قواعد Firestore المنشورة. ${code}`;
    }

    if (error?.code === "auth/account-exists-with-different-credential") {
      return "هذا البريد مستخدم في حساب موجود بطريقة تسجيل دخول أخرى. ادخل أولًا بالطريقة التي أُنشئ بها الحساب حتى نحافظ على تقدمك؛ لا تنشئ حسابًا جديدًا.";
    }

    // A learner who mistypes a password gets one plain sentence, with no provider name and no error code.
    if (SIGNIN_CREDENTIAL_CODES.has(error?.code)) {
      return "البريد الإلكتروني أو كلمة المرور غير صحيحة. جرّب «نسيت كلمة المرور».";
    }

    if (error?.code) {
      return `${authError(error)}${code}`;
    }

    return error?.message || "حدث خطأ غير متوقع. حاول مرة أخرى.";
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!validateFields() || submitButton?.disabled) {
      return;
    }

    const originalText = submitButton?.textContent || "";

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "جارٍ التحقق...";
    }

    displayMessage("");

    try {
      if (isSignup) {
        if (!nameInput || !emailInput || !passwordInput) {
          throw new Error("بعض حقول إنشاء الحساب غير موجودة.");
        }

        await registerUser(
          nameInput.value.trim(),
          emailInput.value.trim(),
          passwordInput.value
        );
      } else {
        if (!emailInput || !passwordInput) {
          throw new Error("حقول تسجيل الدخول غير موجودة.");
        }

        await loginUser(
          emailInput.value.trim(),
          passwordInput.value
        );
      }

      window.location.replace(getNextPage());
    } catch (error) {
      // Log diagnostic metadata only. Never log passwords or form values.
      console.error("CodeQuest authentication flow failed:", {
        code: error?.code || null,
        profileStage: error?.profileStage || null,
        accountCreated: error?.accountCreated === true,
        message: error?.message || String(error)
      });

      if (isSignup && error?.code === "auth/email-already-in-use") {
        displayExistingAccountMessage();
      } else {
        displayMessage(getErrorMessage(error), true);
      }
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = originalText;
      }
    }
  });

  if (googleButton) {
    googleButton.addEventListener("click", async () => {
      if (googleButton.disabled) return;
      const googleLabel = googleButton.querySelector("span:last-child");
      const originalLabel = googleLabel?.textContent || "المتابعة باستخدام Google";
      googleButton.disabled = true;
      googleButton.setAttribute("aria-busy", "true");
      if (googleLabel) googleLabel.textContent = "جارٍ الاتصال بـ Google...";
      displayMessage("");

      try {
        const user = await signInWithGoogle();
        if (user?.uid) {
          window.location.replace(getNextPage());
        }
      } catch (error) {
        console.error("CodeQuest Google sign-in failed:", {
          code: error?.code || null,
          message: error?.message || String(error)
        });
        displayMessage(getErrorMessage(error), true);
        googleButton.disabled = false;
        googleButton.removeAttribute("aria-busy");
        if (googleLabel) googleLabel.textContent = originalLabel;
      }
    });
  }

  // عند العودة من Google، استخرج النتيجة ثم أنشئ ملف Firestore فقط إذا لم يكن موجودًا.
  // لا نعرض رسالة خطأ إلا إذا كان الطالب عائدًا فعلًا من تحويل Google؛
  // أي فشل شبكة عند فتح الصفحة عاديًا يبقى في الكونسول فقط.
  const fromGoogleRedirect = googleRedirectReturned();
  completeGoogleRedirect()
    .then(user => {
      if (user) window.location.replace(getNextPage());
    })
    .catch(error => {
      console.error("CodeQuest Google redirect completion failed:", {
        code: error?.code || null,
        message: error?.message || String(error)
      });
      if (!fromGoogleRedirect && !error?.hadSession) return;
      displayMessage(getErrorMessage(error), true);
      if (googleButton) {
        googleButton.disabled = false;
        googleButton.removeAttribute("aria-busy");
        const label = googleButton.querySelector("span:last-child");
        if (label) label.textContent = "المتابعة باستخدام Google";
      }
    });

  const resetButton = document.getElementById("resetPassword");

  async function sendResetLink(button) {
    if (!emailInput || button.disabled) return;

    const email = emailInput.value.trim();
    const emailProblem = fieldMessage(emailInput);
    if (emailProblem) {
      emailInput.setAttribute("aria-invalid", "true");
      emailInput.classList.add("is-invalid");
      displayMessage(emailProblem, true);
      try {
        emailInput.focus();
      } catch {
        /* focus is best effort */
      }
      return;
    }

    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "جارٍ إرسال الرابط...";

    try {
      await resetPassword(email);
      displayMessage(
        "بعتنالك رابط إعادة تعيين كلمة المرور على بريدك."
      );
    } catch (error) {
      displayMessage(getErrorMessage(error), true);
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  if (resetButton && !isSignup) {
    resetButton.addEventListener("click", () => sendResetLink(resetButton));
  }
}
