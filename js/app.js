/* App shell, routing, session handling. */
"use strict";

const NAV = () => [
  [["/", "house", t("Home", "হোম")], ["/panel", "layout-dashboard", t("My panel", "আমার প্যানেল")], ["/questions", "file-question-mark", t("Question bank", "প্রশ্ন ব্যাংক")], ["/notes", "notebook-text", t("Notes", "নোট")], ["/research", "microscope", t("Research", "গবেষণা")], ["/saved", "bookmark", t("Saved", "সেভ করা")]],
  [["/routine", "calendar-days", t("Class routine", "ক্লাস রুটিন")], ["/deadlines", "alarm-clock", t("Deadlines", "ডেডলাইন")], ["/map", "map", t("Campus map", "ক্যাম্পাস ম্যাপ")], ["/medical", "heart-pulse", t("Medical center", "মেডিকেল সেন্টার")], ["/complaints", "megaphone", t("Complaints", "অভিযোগ")]],
  [["/people", "user-search", t("People", "মানুষ")], ["/groups", "users", t("Study groups", "স্টাডি গ্রুপ")], ["/teachers", "graduation-cap", t("Teachers", "শিক্ষক")], ["/alumni", "briefcase", t("Alumni", "অ্যালামনাই")], isAdmin() && ["/admin", "shield", t("Admin panel", "অ্যাডমিন প্যানেল"), "approvals"]].filter(Boolean)
];
const ADMIN_NAV = () => [["/admin", "layout-dashboard", t("Overview", "সারসংক্ষেপ")], ["/admin/approvals", "clipboard-check", t("Approvals", "অনুমোদন"), "approvals"], ["/admin/users", "users", t("Members", "সদস্য")], ["/admin/reports", "flag", t("Reports", "রিপোর্ট")], ["/admin/complaints", "megaphone", t("Complaints", "অভিযোগ")], ["/admin/announce", "bell", t("Announcements", "ঘোষণা")]];
const PARENT = { question: "/questions", trends: "/questions", note: "/notes", post: "/", group: "/groups", chat: "/messages", proctor: "/complaints", rooms: "/map", requests: "/panel", settings: "/panel" };
const badges = { messages: 0, notifications: 0, approvals: 0, appointments: 0 };
let shell = null, adminMode = false, leavers = [], entered = false;
const onLeave = fn => leavers.push(fn);

function drawShell() {
  adminMode = isAdmin() && route()[0] === "admin";
  const link = ([path, ic, label, count]) => h("a", { href: "#" + path, "data-path": path }, icon(ic), h("span", label), count && badge(count));
  const groups = adminMode ? [ADMIN_NAV(), [["/map", "map", t("Campus map", "ক্যাম্পাস ম্যাপ")], ["/rooms", "map-pin", t("Rooms", "রুম")], ["/panel", "arrow-left", t("User panel", "ইউজার প্যানেল")]]] : NAV();
  const main = shell?.main || h("main.page", { id: "main", tabindex: "-1" });
  const badge = k => h("b.count", { "data-badge": k, hidden: true });
  const more = () => { const d = openDialog(t("Menu", "মেনু"), h("nav.more", groups.flat().map(link), link(["/settings", "settings", t("Settings", "সেটিংস")]))); d.addEventListener("click", e => e.target.closest("a") && d.close()); };
  fill(document.getElementById("app"),
    h("a.skip", { href: "#main", onclick: e => { e.preventDefault(); main.focus(); } }, t("Skip to content", "মূল অংশে যান")),
    h("header.topbar", h("a.brand", { href: "#/" }, h("span.brand-mark", "Q"), h("span", adminMode ? t("CampusQ Admin", "CampusQ অ্যাডমিন") : "CampusQ")), h("a.top-search", { href: "#/search" }, icon("search"), h("span", t("Search questions, notes and people", "প্রশ্ন, নোট ও মানুষ খুঁজুন"))),
      h("nav.top-actions", { "aria-label": t("Account", "অ্যাকাউন্ট") }, h("a.icon-btn", { href: "#/messages", "aria-label": t("Messages", "মেসেজ"), title: t("Messages", "মেসেজ") }, icon("message-square"), badge("messages")), h("a.icon-btn", { href: "#/notifications", "aria-label": t("Notifications", "নোটিফিকেশন"), title: t("Notifications", "নোটিফিকেশন") }, icon("bell"), badge("notifications")), h("a.icon-btn.wide-only", { href: "#/settings", "aria-label": t("Settings", "সেটিংস"), title: t("Settings", "সেটিংস") }, icon("settings")), h("a.me", { href: "#/u/" + uid(), "aria-label": t("My profile", "আমার প্রোফাইল") }, avatar(me.profile, "s")))),
    h("div.body", { class: adminMode ? "admin" : "" }, h("nav.sidebar", { "aria-label": t("Main", "মূল মেনু") }, groups.map(g => h("div", g.map(link)))), h("div.window", main)),
    h("nav.bottombar", { "aria-label": t("Main", "মূল মেনু") }, (adminMode ? ADMIN_NAV().slice(0, 4) : [["/", "house", t("Home", "হোম")], ["/questions", "file-question-mark", t("Questions", "প্রশ্ন")], ["/notes", "notebook-text", t("Notes", "নোট")], ["/panel", "layout-dashboard", t("My panel", "প্যানেল")]]).map(link), h("button", { type: "button", onclick: more }, icon("menu"), h("span", t("Menu", "মেনু")))));
  shell = { main }; drawBadges(); markActive();
}
function drawBadges() { document.querySelectorAll("[data-badge]").forEach(b => { const n = badges[b.dataset.badge]; b.hidden = !n; b.textContent = n > 99 ? num(99) + "+" : num(n); }); document.title = (badges.messages + badges.notifications ? `(${badges.messages + badges.notifications}) ` : "") + "CampusQ"; }
async function refreshBadges() {
  if (!uid()) return;
  const head = { count: "exact", head: true };
  const [w, m, n, a, ap] = await Promise.all([isAdmin() ? pendingCount().catch(() => 0) : 0, db.from("messages").select("*", head).eq("recipient_id", uid()).is("read_at", null), db.from("notifications").select("*", head).is("read_at", null), db.from("announcements").select("*", head).gt("created_at", me.settings.announcements_seen_at), db.from("appointments").select("*", head).eq("user_id", uid()).in("status", ["booked", "serving"]).gte("date", new Date().toISOString().slice(0, 10))]);
  badges.approvals = w; badges.messages = m.count || 0; badges.notifications = (n.count || 0) + (a.count || 0); badges.appointments = ap.count || 0; drawBadges();
}
function route() { const [name = "", ...rest] = (location.hash.startsWith("#/") ? location.hash.slice(2) : "").split("/"); return [name || "feed", rest.join("/")]; }
function markActive() { const [name, arg] = route(), path = PARENT[name] || (name === "admin" && arg ? "/admin/" + arg : "") || (name === "feed" ? "/" : "/" + name); document.querySelectorAll("[data-path]").forEach(a => { if (a.dataset.path === path) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }); }
function render() {
  if (!entered) return;
  leavers.splice(0).forEach(f => f());
  const [name, arg] = route(), page = h("div.page-in", { class: "p-" + name });
  if (adminMode !== (isAdmin() && name === "admin")) drawShell();
  // ids in the address are used in database filters, so accept only real ids
  const bad = ["post", "group", "u", "chat", "question", "note"].includes(name) && !/^[0-9a-f-]{36}$/i.test(arg);
  fill(shell.main, page); markActive(); shell.main.scrollTo(0, 0);
  if (!Object.hasOwn(pages, name) || bad) return add(page, empty("circle-alert", t("Page not found", "পেজ পাওয়া যায়নি"), null, button(t("Go home", "হোমে যান"), { onclick: () => go("/") })));
  pages[name](page, arg);
}
function redraw() { if (entered) { drawShell(); render(); } else authView(); }

/** Loads the signed-in person's data and opens the app. */
let channel = null, timers = [];
async function enter() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return leave();
  try {
    const level = await authed(db.auth.mfa.getAuthenticatorAssuranceLevel());
    if (level.nextLevel === "aal2" && level.currentLevel !== "aal2") {
      const factor = (await authed(db.auth.mfa.listFactors())).totp[0];
      if (factor) return showAuth(() => twoStepView(factor.id));
    }
    const id = session.user.id;
    const [profile, settings] = await Promise.all([q(db.from("profiles").select("*").eq("id", id).maybeSingle()), q(db.from("user_settings").select("*").eq("user_id", id).maybeSingle())]);
    if (!profile || !settings) { await signOut(); toast(t("This account has no profile. Create it again or ask an admin.", "এই অ্যাকাউন্টের প্রোফাইল নেই। আবার খুলুন, অথবা অ্যাডমিনকে জানান।"), true); return; }
    me.profile = profile; me.settings = settings;
    if (profile.status !== "active") return showAuth(suspendedView);
    if ((!profile.student_id && profile.role !== "teacher") || !profile.department) return showAuth(completeProfileView);
    const [likes, marks, follows] = await Promise.all([q(db.from("post_likes").select("post_id").eq("user_id", id).order("created_at", { ascending: false }).limit(1000)), q(db.from("bookmarks").select("id,question_id,note_id,post_id").limit(1000)), q(db.from("follows").select("followee_id").eq("follower_id", id).limit(1000))]);
    me.likes = new Set(likes.map(l => l.post_id)); me.following = new Set(follows.map(f => f.followee_id));
    me.marks = new Map(marks.map(b => [b.question_id ? "question" + b.question_id : b.note_id ? "note" + b.note_id : "post" + b.post_id, b.id]));
  } catch (e) { console.error(e); return fill(document.getElementById("app"), h("main.fatal", empty("circle-alert", t("CampusQ couldn't start", "CampusQ চালু করা যায়নি"), errorText(e), h("div.row.center", button(t("Try again", "আবার চেষ্টা করুন"), { kind: "primary", onclick: enter }), button(t("Sign out", "সাইন আউট"), { kind: "quiet", onclick: signOut }))))); }
  entered = true; shell = null; drawShell(); render(); refreshBadges().catch(console.warn);
  stopLive();
  channel = db.channel("me-" + uid())
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `recipient_id=eq.${uid()}` }, ({ new: m }) => { if (chatListener) chatListener(m); else if (route()[0] === "messages") render(); refreshBadges(); })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${uid()}` }, refreshBadges).subscribe();
  routineCache = null; classReminder(); timers = [setInterval(classReminder, 30000), setInterval(() => refreshBadges().catch(() => {}), 60000)];
}
function stopLive() { timers.forEach(clearInterval); timers = []; if (channel) db.removeChannel(channel); channel = null; }
function leave() { stopLive(); leavers.splice(0).forEach(f => f()); entered = false; shell = null; me.profile = me.settings = null; me.likes.clear(); me.marks.clear(); me.following.clear(); badges.messages = badges.notifications = badges.approvals = badges.appointments = 0; showAuth(signInView); }

document.documentElement.lang = LANG;
window.addEventListener("hashchange", () => { if (!location.hash || location.hash.startsWith("#/")) render(); });
if (!db) signInView();
else {
  let current = null;
  // Work is moved out of the callback because Supabase holds a lock while it runs.
  db.auth.onAuthStateChange((event, session) => setTimeout(() => {
    if (!session) { current = null; return leave(); }
    if (!["SIGNED_IN", "INITIAL_SESSION"].includes(event) || current === session.user.id) return;
    current = session.user.id; enter();
  }, 0));
}
