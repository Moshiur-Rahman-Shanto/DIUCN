/* Sign-in, sign-up, first-time profile. */
"use strict";

const DOMAIN = (CONFIG.emailDomain || "diu.edu.bd").toLowerCase();
/** Accepts "242-15-101" or a full address and returns a full @diu.edu.bd address, or null. */
function campusEmail(input) {
  const v = String(input || "").trim().toLowerCase();
  const full = v.includes("@") ? v : `${v}@${DOMAIN}`;
  return new RegExp(`^[a-z0-9._%+-]+@${DOMAIN.replace(/\./g, "\\.")}$`).test(full) ? full : null;
}
const domainError = () => new Error(t(`Use your university email. Only addresses ending in @${DOMAIN} can open an account.`, `আপনার বিশ্ববিদ্যালয়ের ইমেইল দিন। শুধু @${DOMAIN} ইমেইল দিয়েই অ্যাকাউন্ট খোলা যায়।`));
function authError(e) {
  const c = e?.code || "", m = e?.message || "";
  if (c === "user_already_exists") return new Error(t("This email already has an account. Sign in instead.", "এই ইমেইলে আগে থেকেই অ্যাকাউন্ট আছে। সাইন ইন করুন।"));
  if (c === "invalid_credentials") return new Error(t("The email or password is wrong.", "ইমেইল বা পাসওয়ার্ড ভুল।"));
  if (c === "signup_disabled") return new Error(t("New sign-ups are turned off in Supabase. The site admin needs to turn on \"Allow new users to sign up\".", "Supabase-এ নতুন সাইন আপ বন্ধ করা আছে। সাইটের অ্যাডমিনকে \"Allow new users to sign up\" চালু করতে হবে।"));
  if (c === "email_provider_disabled") return new Error(t("Email sign-in is turned off in Supabase. The site admin needs to turn on the Email provider.", "Supabase-এ ইমেইল দিয়ে সাইন ইন বন্ধ করা আছে। সাইটের অ্যাডমিনকে Email provider চালু করতে হবে।"));
  if (c === "email_address_not_authorized" || c === "over_email_send_rate_limit" || /sending confirmation/i.test(m)) return confirmStillOn();
  if (c.includes("rate_limit") || e?.status === 429) return new Error(t("Too many tries. Wait a little, then try again.", "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।"));
  if (c === "weak_password") return new Error(t("Choose a stronger password: at least 8 characters with letters and numbers.", "আরও শক্তিশালী পাসওয়ার্ড দিন: অন্তত ৮ অক্ষর, সাথে সংখ্যা।"));
  if (c === "same_password") return new Error(t("Choose a password you haven't used here before.", "আগেরটা থেকে আলাদা পাসওয়ার্ড দিন।"));
  if (/only @/i.test(m)) return domainError();
  if (/database error/i.test(m)) return new Error(t(`The account couldn't be created. Check that the email ends in @${DOMAIN}. If it does, ask an admin to check the database setup.`, `অ্যাকাউন্ট খোলা যায়নি। ইমেইলের শেষে @${DOMAIN} আছে কি না দেখুন। থাকলে অ্যাডমিনকে ডাটাবেস সেটআপ দেখতে বলুন।`));
  return e;
}
/** Shown when Supabase still waits for a confirmation email that this site doesn't use. */
const confirmStillOn = () => new Error(t("This account is waiting for email confirmation. The site admin needs to turn off \"Confirm email\" in Supabase.", "অ্যাকাউন্টটি ইমেইল নিশ্চিত হওয়ার অপেক্ষায় আছে। সাইটের অ্যাডমিনকে Supabase-এ \"Confirm email\" বন্ধ করতে হবে।"));
const checkPassword = p => { if (p.length < 8 || !/[0-9]/.test(p) || !/[^0-9]/.test(p)) throw authError({ code: "weak_password" }); };
const authed = async call => { const { data, error } = await call; if (error) throw authError(error); return data; };

function authShell(...content) {
  const root = document.getElementById("app");
  fill(root, h("main.auth",
    h("section.auth-side", h("div.brand", h("span.brand-mark", "Q"), "CampusQ"),
      h("p", t("Past questions, class notes and your campus, shared by DIU students.", "আগের প্রশ্ন, ক্লাস নোট আর ক্যাম্পাসের সব খবর, DIU শিক্ষার্থীদের নিজেদের জায়গা।"))),
    h("section.auth-main", h("div.auth-top", h("div.brand.small-only", h("span.brand-mark", "Q"), "CampusQ"), langButton()), h("div.auth-box", content),
      h("footer", h("p", t("Student-made. Not an official Daffodil International University service.", "শিক্ষার্থীদের তৈরি। ড্যাফোডিল ইন্টারন্যাশনাল ইউনিভার্সিটির অফিসিয়াল সেবা নয়।")), h("p", t("Created by Moshiur Rahman Shanto", "তৈরি করেছেন Moshiur Rahman Shanto"))))));
}
function langButton() {
  return button(LANG === "bn" ? "English" : "বাংলা", { icon: "languages", kind: "quiet small", onclick: () => { LANG = LANG === "bn" ? "en" : "bn"; store.set("lang", LANG); document.documentElement.lang = LANG; redraw(); } });
}
const emailField = value => ({ name: "email", label: t("University email", "বিশ্ববিদ্যালয়ের ইমেইল"), required: true, value, autocomplete: "username", inputmode: "email", placeholder: "name15-0000@" + DOMAIN });

let authView = () => signInView();
const showAuth = view => { authView = view; view(); };

function signInView(email) {
  authShell(h("h1", t("Sign in", "সাইন ইন")),
    !configured && h("div.notice", icon("circle-alert"), h("p", t("Supabase isn't connected yet. Put your project URL and publishable key in js/config.js.", "Supabase এখনও সংযুক্ত হয়নি। js/config.js ফাইলে প্রজেক্টের URL ও publishable key বসান।"))),
    form([emailField(email ?? store.get("email", "")),
      { name: "password", label: t("Password", "পাসওয়ার্ড"), type: "password", required: true, autocomplete: "current-password" }],
    t("Sign in", "সাইন ইন"), async v => {
      needConfig();
      const mail = campusEmail(v.email);
      if (!mail) throw domainError();
      store.set("email", mail);
      const { error } = await db.auth.signInWithPassword({ email: mail, password: v.password });
      if (error?.code === "email_not_confirmed") throw confirmStillOn();
      if (error) throw authError(error);
    }),
    h("div.auth-links", h("button.link", { type: "button", onclick: () => showAuth(forgotView) }, t("Forgot password?", "পাসওয়ার্ড ভুলে গেছেন?"))),
    googleButton(),
    h("p.auth-switch", t("New here?", "নতুন এসেছেন?"), " ", h("button.link", { type: "button", onclick: () => showAuth(signUpView) }, t("Create an account", "অ্যাকাউন্ট খুলুন"))));
}
function needConfig() { if (!configured) throw new Error(t("Connect Supabase first: edit js/config.js.", "আগে Supabase সংযুক্ত করুন: js/config.js এডিট করুন।")); }
function googleButton() {
  if (!CONFIG.googleSignIn) return null;
  return button(t("Continue with DIU Google account", "DIU Google অ্যাকাউন্ট দিয়ে চালিয়ে যান"), { kind: "block", icon: "mail", onclick: () => attempt(async () => {
    needConfig(); await authed(db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname, queryParams: { hd: DOMAIN, prompt: "select_account" } } }));
  }) });
}

function signUpView() {
  authShell(h("h1", t("Create your account", "অ্যাকাউন্ট খুলুন")),
    h("p.lead", t(`Use your own @${DOMAIN} email.`, `আপনার নিজের @${DOMAIN} ইমেইল দিন।`)),
    form([
      { name: "full_name", label: t("Full name", "পূর্ণ নাম"), required: true, min: 2, max: 80, autocomplete: "name" },
      { name: "student_id", label: t("Student ID", "স্টুডেন্ট আইডি"), required: true, max: 24, half: true, placeholder: "242-15-000" },
      { name: "batch", label: t("Batch", "ব্যাচ"), required: true, max: 40, half: true, placeholder: "61" },
      { name: "department", label: t("Department", "ডিপার্টমেন্ট"), required: true, max: 60, list: DEPARTMENTS },
      emailField(),
      { name: "password", label: t("Password", "পাসওয়ার্ড"), type: "password", required: true, min: 8, autocomplete: "new-password", help: t("At least 8 characters, with a number.", "অন্তত ৮ অক্ষর, সাথে একটি সংখ্যা।") }
    ], t("Create account", "অ্যাকাউন্ট খুলুন"), async v => {
      needConfig();
      const mail = campusEmail(v.email);
      if (!mail) throw domainError();
      if (!/^[0-9A-Za-z-]{3,24}$/.test(v.student_id)) throw new Error(t("Student ID can only have letters, numbers and dashes.", "স্টুডেন্ট আইডিতে শুধু অক্ষর, সংখ্যা ও ড্যাশ থাকতে পারে।"));
      checkPassword(v.password);
      store.set("email", mail);
      const data = await authed(db.auth.signUp({ email: mail, password: v.password, options: {
        data: { full_name: v.full_name, student_id: v.student_id, department: v.department, batch: v.batch } } }));
      if (data.user && data.user.identities?.length === 0) throw new Error(t("This email already has an account. Sign in instead.", "এই ইমেইলে আগে থেকেই অ্যাকাউন্ট আছে। সাইন ইন করুন।"));
      if (!data.session) throw confirmStillOn();
    }),
    h("p.auth-switch", t("Already have an account?", "আগে থেকেই অ্যাকাউন্ট আছে?"), " ", h("button.link", { type: "button", onclick: () => showAuth(signInView) }, t("Sign in", "সাইন ইন"))));
}

function forgotView() {
  authShell(h("h1", t("Forgot your password?", "পাসওয়ার্ড ভুলে গেছেন?")),
    h("p.lead", t("Ask a CampusQ admin to set a new one. Have your student ID card ready so they can check it's you.", "CampusQ-এর একজন অ্যাডমিনকে নতুন পাসওয়ার্ড দিতে বলুন। পরিচয় মেলানোর জন্য স্টুডেন্ট আইডি কার্ড সাথে রাখুন।")),
    h("div.auth-links", h("button.link", { type: "button", onclick: () => showAuth(signInView) }, t("Back to sign in", "সাইন ইনে ফিরে যান"))));
}

/** Second step for accounts that turned it on. The database refuses them until the code is right. */
function twoStepView(factorId) {
  authShell(h("h1", t("Enter your code", "কোড লিখুন")),
    h("p.lead", t("Open your authenticator app and type the 6-digit code for CampusQ.", "অথেনটিকেটর অ্যাপ খুলে CampusQ-এর ৬ সংখ্যার কোডটি লিখুন।")),
    form([codeField()], t("Continue", "এগিয়ে যান"), async v => { await verifyCode(factorId, v.code); await enter(); }),
    h("div.auth-links", h("button.link", { type: "button", onclick: signOut }, t("Sign out", "সাইন আউট"))));
}
const codeField = () => ({ name: "code", label: t("6-digit code", "৬ সংখ্যার কোড"), required: true, min: 6, max: 6, inputmode: "numeric", autocomplete: "one-time-code", transform: v => v.replace(/[০-৯]/g, d => "০১২৩৪৫৬৭৮৯".indexOf(d)) });
async function verifyCode(factorId, code) {
  const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code });
  if (error?.code === "mfa_verification_failed" || error?.code === "validation_failed") throw new Error(t("That code is wrong. Use the newest one in the app, and check that your phone's time is automatic.", "কোডটি ভুল। অ্যাপের সবচেয়ে নতুন কোডটি দিন, আর ফোনের সময় Automatic আছে কি না দেখুন।"));
  if (error) throw authError(error);
}

/** Shown once if the account has no student ID or department (for example after Google sign-in). */
function completeProfileView() {
  const p = me.profile;
  authShell(h("h1", t("Finish your profile", "প্রোফাইল সম্পূর্ণ করুন")),
    h("p.lead", t("Your student ID was missing or is already used by another account.", "আপনার স্টুডেন্ট আইডি দেওয়া নেই, অথবা অন্য অ্যাকাউন্টে ব্যবহার হয়েছে।")),
    form([
      { name: "full_name", label: t("Full name", "পূর্ণ নাম"), required: true, min: 2, max: 80, value: p.full_name },
      { name: "student_id", label: t("Student ID", "স্টুডেন্ট আইডি"), required: true, max: 24, half: true, value: p.student_id },
      { name: "batch", label: t("Batch", "ব্যাচ"), required: true, max: 40, half: true, value: p.batch },
      { name: "department", label: t("Department", "ডিপার্টমেন্ট"), required: true, max: 60, list: DEPARTMENTS, value: p.department }
    ], t("Save and continue", "সেভ করে এগিয়ে যান"), async v => {
      const { error } = await db.from("profiles").update(v).eq("id", p.id);
      if (error?.code === "23505") throw new Error(t("Another account already uses this student ID. Ask an admin for help if it's yours.", "এই স্টুডেন্ট আইডি অন্য অ্যাকাউন্টে আছে। এটা আপনার হলে অ্যাডমিনকে জানান।"));
      if (error) throw error;
      await enter();
    }),
    h("div.auth-links", h("button.link", { type: "button", onclick: signOut }, t("Sign out", "সাইন আউট"))));
}
function suspendedView() {
  authShell(h("h1", t("Your account is suspended", "আপনার অ্যাকাউন্ট স্থগিত আছে")),
    h("p.lead", t("An admin has suspended this account. Contact them if you think this is a mistake.", "একজন অ্যাডমিন এই অ্যাকাউন্ট স্থগিত করেছেন। ভুল মনে হলে তাঁর সাথে যোগাযোগ করুন।")),
    button(t("Sign out", "সাইন আউট"), { onclick: signOut }));
}
async function signOut() { await db.auth.signOut({ scope: "local" }); }
