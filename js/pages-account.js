/* User panel, settings and admin panel. */
"use strict";

pages.settings = root => {
  const p = me.profile, s = me.settings, staff = ["teacher", "alumni"].includes(p.role);
  const save = async (v, table = "profiles") => { await q(db.from(table).update(v).eq(table === "profiles" ? "id" : "user_id", uid())); Object.assign(table === "profiles" ? me.profile : me.settings, v); drawShell(); toast(t("Saved", "সেভ হয়েছে")); };
  const photo = h("input", { type: "file", hidden: true, accept: IMAGE.types.join(","), onchange: () => { const f = photo.files[0]; if (!f) return; const bad = checkFile(f, IMAGE); if (bad) return toast(bad, true); attempt(async () => { const old = p.avatar_path; await save({ avatar_path: await upload("avatars", "photo", f) }); if (old) db.storage.from("avatars").remove([old]); render(); }); } });
  const blocks = h("div"), twoStep = h("section.panel");
  const drawTwoStep = () => load(twoStep, async () => {
    const all = (await authed(db.auth.mfa.listFactors())).all, active = all.find(f => f.status === "verified");
    const head = [h("h2", t("Two-step sign-in", "দুই ধাপে সাইন ইন"), " ", active ? h("span.tag.ok", icon("circle-check"), t("On", "চালু")) : isAdmin() && h("span.tag.warn", t("Recommended for admins", "অ্যাডমিনের জন্য জরুরি"))),
      h("p.muted", t("Signing in also needs a code from an app on your phone, so a stolen password isn't enough.", "সাইন ইন করতে ফোনের অ্যাপের কোডও লাগবে, তাই পাসওয়ার্ড কেউ জেনে গেলেও ঢুকতে পারবে না।"))];
    if (active) return [head, button(t("Turn off", "বন্ধ করুন"), { kind: "danger", onclick: async () => { if (await confirmDialog(t("Turn off two-step sign-in?", "দুই ধাপে সাইন ইন বন্ধ করবেন?"), t("Your password alone will open this account.", "তখন শুধু পাসওয়ার্ড দিয়েই অ্যাকাউন্টে ঢোকা যাবে।"), t("Turn off", "বন্ধ করুন"))) await attempt(async () => { await authed(db.auth.mfa.unenroll({ factorId: active.id })); await db.auth.refreshSession(); }).then(drawTwoStep); } })];
    return [head, button(t("Turn on", "চালু করুন"), { kind: "primary", icon: "shield", onclick: () => attempt(async () => {
      for (const f of all) await authed(db.auth.mfa.unenroll({ factorId: f.id }));      // unfinished earlier tries
      const f = await authed(db.auth.mfa.enroll({ factorType: "totp", friendlyName: "CampusQ", issuer: "CampusQ" }));
      const d = openDialog(t("Turn on two-step sign-in", "দুই ধাপে সাইন ইন চালু করুন"), [
        h("p", t("1. Install Google Authenticator on your phone and scan this code with it.", "১. ফোনে Google Authenticator ইনস্টল করে এই কোডটি স্ক্যান করুন।")), h("img.qr", { src: f.totp.qr_code, alt: t("QR code for the authenticator app", "অথেনটিকেটর অ্যাপের QR কোড") }),
        h("details", h("summary", t("Can't scan? Type this key", "স্ক্যান হচ্ছে না? এই key লিখুন")), h("code.key", f.totp.secret)),
        h("p", t("2. Type the 6-digit code the app shows.", "২. অ্যাপে দেখানো ৬ সংখ্যার কোড লিখুন।")),
        form([codeField()], t("Turn on", "চালু করুন"), async v => { await verifyCode(f.id, v.code); d.close(); toast(t("Two-step sign-in is on", "দুই ধাপে সাইন ইন চালু হয়েছে")); drawTwoStep(); })], "narrow");
    }) })];
  });
  drawTwoStep();
  add(root, h("div.settings", pageHead(t("Settings", "সেটিংস"), button(t("View my profile", "আমার প্রোফাইল দেখুন"), { kind: "quiet", icon: "user", onclick: () => go("/u/" + uid()) })),
    h("section.panel", h("h2", t("Profile", "প্রোফাইল")), h("div.row", avatar(p, "l"), photo, button(t("Change photo", "ছবি বদলান"), { icon: "camera", onclick: () => photo.click() }), p.avatar_path && button(t("Remove", "সরান"), { kind: "quiet", onclick: () => attempt(async () => { const old = p.avatar_path; await save({ avatar_path: null }); db.storage.from("avatars").remove([old]); render(); }) })),
      form([
        { name: "full_name", label: t("Full name", "পূর্ণ নাম"), required: true, min: 2, max: 80, value: p.full_name }, p.role !== "teacher" && { name: "student_id", label: t("Student ID", "স্টুডেন্ট আইডি"), required: true, max: 24, half: true, value: p.student_id }, { name: "batch", label: t("Batch", "ব্যাচ"), max: 40, half: true, value: p.batch }, { name: "department", label: t("Department", "ডিপার্টমেন্ট"), required: true, max: 60, list: DEPARTMENTS, value: p.department },
        { name: "bio", label: t("About you", "আপনার সম্পর্কে"), type: "textarea", rows: 3, max: 400, value: p.bio }, { name: "courses", label: t("Courses this semester", "এই সেমিস্টারের কোর্স"), value: p.courses.join(", "), transform: v => toList(v).map(courseCode), help: t("Separate with commas", "কমা দিয়ে আলাদা করুন") }, { name: "skills", label: t("Skills", "স্কিল"), value: p.skills.join(", "), transform: toList, help: t("Separate with commas", "কমা দিয়ে আলাদা করুন") }, { name: "interests", label: t("Research interests", "গবেষণার আগ্রহ"), value: p.interests.join(", "), transform: toList, help: t("Used to match you with people and teachers", "মানুষ ও শিক্ষকের সাথে মিল খুঁজতে ব্যবহার হয়") }, { name: "projects", label: t("Projects", "প্রজেক্ট"), value: p.projects.join(", "), transform: toList },
        staff && { name: "designation", label: t("Job title", "পদবি"), max: 80, half: true, value: p.designation }, staff && { name: "organization", label: t("Organization", "প্রতিষ্ঠান"), max: 100, half: true, value: p.organization }, staff && { name: "country", label: t("Country", "দেশ"), max: 60, half: true, value: p.country }, staff && { name: "office_hours", label: t("Office hours", "অফিস আওয়ার"), max: 160, half: true, value: p.office_hours },
        { name: "link", label: t("Website or publication page", "ওয়েবসাইট বা পাবলিকেশন পেজ"), max: 290, value: p.link, transform: toLink }, staff && { name: "accepting_requests", label: p.role === "teacher" ? t("Accept meeting requests", "মিটিংয়ের অনুরোধ নিন") : t("Accept mentorship requests", "মেন্টরশিপের অনুরোধ নিন"), type: "checkbox", value: p.accepting_requests }
      ], t("Save profile", "প্রোফাইল সেভ করুন"), v => save(v))),
    h("section.panel", h("h2", t("Privacy", "প্রাইভেসি")), form([
      { name: "is_locked", label: t("Lock my profile", "প্রোফাইল লক করুন"), type: "checkbox", value: p.is_locked, help: t("Others will see only your name, photo and department.", "অন্যরা শুধু নাম, ছবি ও ডিপার্টমেন্ট দেখবে।") }, { name: "phone", label: t("Phone", "ফোন"), type: "tel", max: 24, value: s.phone, half: true }, { name: "address", label: t("Address", "ঠিকানা"), max: 160, value: s.address, half: true }, { name: "show_phone", label: t("Show my phone number to members", "সদস্যদের ফোন নম্বর দেখান"), type: "checkbox", value: s.show_phone }, { name: "show_address", label: t("Show my address to members", "সদস্যদের ঠিকানা দেখান"), type: "checkbox", value: s.show_address }
    ], t("Save privacy", "প্রাইভেসি সেভ করুন"), async ({ is_locked, ...v }) => { await q(db.from("profiles").update({ is_locked }).eq("id", uid())); me.profile.is_locked = is_locked; await save(v, "user_settings"); }), blocks),
    p.role === "student" && h("section.panel", h("h2", t("Teacher or alumni?", "আপনি কি শিক্ষক বা অ্যালামনাই?")), p.requested_role ? h("div.row.between", h("p", t(`You asked for the ${roleName(p.requested_role).toLowerCase()} role. An admin will review it.`, `আপনি ${roleName(p.requested_role)} ভূমিকা চেয়েছেন। একজন অ্যাডমিন দেখে অনুমোদন করবেন।`)), button(t("Cancel request", "অনুরোধ বাতিল"), { kind: "quiet", onclick: () => attempt(() => save({ requested_role: null })).then(render) })) : [h("p.muted", t("Ask for the role and an admin will approve it.", "ভূমিকার জন্য অনুরোধ করুন, অ্যাডমিন অনুমোদন করবেন।")), h("div.row", ["teacher", "alumni"].map(r => button(r === "teacher" ? t("I'm a teacher", "আমি শিক্ষক") : t("I'm an alumnus", "আমি অ্যালামনাই"), { onclick: () => attempt(() => save({ requested_role: r })).then(render) })))]),
    h("section.panel", h("h2", t("Language", "ভাষা")), h("div.row", langButton())),
    h("section.panel", h("h2", t("Password and sessions", "পাসওয়ার্ড ও সেশন")), h("p.muted", p.email), form([{ name: "password", label: t("New password", "নতুন পাসওয়ার্ড"), type: "password", required: true, min: 8, autocomplete: "new-password", help: t("At least 8 characters, with a number.", "অন্তত ৮ অক্ষর, সাথে একটি সংখ্যা।") }], t("Change password", "পাসওয়ার্ড বদলান"), async (v, el) => { checkPassword(v.password); await authed(db.auth.updateUser({ password: v.password })); el.reset(); toast(t("Password changed", "পাসওয়ার্ড বদলানো হয়েছে")); }),
      h("div.row", button(t("Sign out on other devices", "অন্য সব ডিভাইস থেকে সাইন আউট"), { icon: "monitor-smartphone", onclick: () => attempt(() => authed(db.auth.signOut({ scope: "others" })), t("Other devices are signed out", "অন্য ডিভাইসগুলো সাইন আউট হয়েছে")) }), button(t("Sign out", "সাইন আউট"), { icon: "log-out", onclick: signOut }))),
    twoStep,
    h("section.panel", h("h2", t("Delete account", "অ্যাকাউন্ট মুছুন")), h("p.muted", t("Your profile, posts, messages and settings are erased. Questions and notes you shared stay without your name.", "আপনার প্রোফাইল, পোস্ট, মেসেজ ও সেটিংস মুছে যাবে। শেয়ার করা প্রশ্ন ও নোট আপনার নাম ছাড়া থেকে যাবে।")), button(t("Delete my account", "আমার অ্যাকাউন্ট মুছুন"), { kind: "danger", icon: "trash-2", onclick: async () => { if (await confirmDialog(t("Delete your account?", "অ্যাকাউন্ট মুছে ফেলবেন?"), t("This can't be undone.", "এটা আর ফেরানো যাবে না।"), t("Delete account", "অ্যাকাউন্ট মুছুন")) && await attempt(() => q(db.rpc("delete_my_account")))) await signOut(); } })),
    h("p.credit", t("CampusQ is made by a student and isn't an official DIU service. Created by Moshiur Rahman Shanto.", "CampusQ একজন শিক্ষার্থীর তৈরি, DIU-এর অফিসিয়াল সেবা নয়। তৈরি করেছেন Moshiur Rahman Shanto।"))));
  load(blocks, async () => { const rows = await q(db.from("blocks").select(`blocked_id,person:directory!blocked_id(${PERSON})`)); return rows.length ? [h("h3", t("Blocked people", "ব্লক করা মানুষ")), rows.map(b => h("div", personRow(b.person, "", button(t("Unblock", "আনব্লক"), { kind: "small", onclick: () => attempt(() => toggleBlock(b.blocked_id, true)).then(render) }))))] : []; });
};

/* ---------- Admin ---------- */
pages.admin = (root, tab) => {
  if (!isAdmin()) return add(root, empty("lock", t("Admins only", "শুধু অ্যাডমিনের জন্য")));
  const box = h("div"), current = tab || "overview";
  const count = async (table, f = c => c) => { const { count: n, error } = await f(db.from(table).select("*", { count: "exact" })).limit(1); if (error) throw error; return n; };
  const views = {
    async overview() {
      const [waiting, members, qs, notes, reports, open, roles] = await Promise.all([pendingCount(), count("profiles"), count("questions"), count("notes"), count("reports", c => c.eq("status", "open")), count("complaints", c => c.in("status", ["submitted", "reviewing"])), count("profiles", c => c.not("requested_role", "is", null))]);
      const row = (l, n, tab) => h("tr", h("th", l), h("td", num(n)), h("td", tab && h("button.link", { type: "button", onclick: () => go("/admin/" + tab) }, t("Open", "খুলুন"))));
      return [h("div.table-wrap", h("table", h("tbody", row(t("Uploads waiting for approval", "অনুমোদনের অপেক্ষায় থাকা আপলোড"), waiting, "approvals"), row(t("Members", "সদস্য"), members, "users"), row(t("Role requests waiting", "অপেক্ষমাণ ভূমিকার অনুরোধ"), roles, "users"), row(t("Open reports", "খোলা রিপোর্ট"), reports, "reports"), row(t("Open complaints", "খোলা অভিযোগ"), open, "complaints"), row(t("Questions", "প্রশ্ন"), qs), row(t("Notes", "নোট"), notes)))), h("div.notice", icon("lock"), h("p", t("Admins can't read private messages. The database only shows a message to its sender and receiver.", "অ্যাডমিনরা ব্যক্তিগত মেসেজ পড়তে পারেন না। ডাটাবেস শুধু প্রেরক ও প্রাপককেই মেসেজ দেখায়।")))];
    },
    async users() {
      const list = h("div"); let s = "", waiting = false;
      const show = () => fill(list, pagedList((a, b) => { let c = db.from("profiles").select("id,full_name,email,student_id,department,avatar_path,role,requested_role,status").order("created_at", { ascending: false }).range(a, b); if (term(s)) c = c.or(`full_name.ilike."${like(s)}",email.ilike."${like(s)}",student_id.ilike."${like(s)}"`); if (waiting) c = c.not("requested_role", "is", null); return q(c); }, u => {
        const change = (role, status) => attempt(() => q(db.rpc("admin_update_user", { p_user: u.id, p_role: role, p_status: status })), t("Updated", "আপডেট হয়েছে")).then(show);
        const sel = h("select.slim", { "aria-label": t("Role of ", "ভূমিকা: ") + u.full_name, onchange: e => change(e.target.value, u.status) }, ["student", "teacher", "alumni", "admin"].map(r => h("option", { value: r }, roleName(r)))); sel.value = u.role;
        return h("div.list-row", avatar(u), h("div.grow", h("strong", u.full_name), metaLine(u.email, u.student_id, u.department), u.requested_role && h("div.row", h("span.tag.warn", t("Wants: ", "চান: ") + roleName(u.requested_role)), button(t("Approve", "অনুমোদন"), { kind: "small primary", onclick: () => change(u.requested_role, u.status) }), button(t("Decline", "বাতিল"), { kind: "small quiet", onclick: () => change(u.role, u.status) }))),
          u.id === uid() ? h("span.muted", t("You", "আপনি")) : [sel, button(u.status === "active" ? t("Suspend", "স্থগিত করুন") : t("Restore", "সচল করুন"), { kind: "small " + (u.status === "active" ? "danger" : ""), onclick: async () => { if (u.status === "suspended" || await confirmDialog(t("Suspend this account?", "অ্যাকাউন্ট স্থগিত করবেন?"), u.full_name, t("Suspend", "স্থগিত করুন"))) change(u.role, u.status === "active" ? "suspended" : "active"); } })]);
      }, empty("users", t("No members match", "কোনো সদস্য মেলেনি")), "list"));
      show(); return [h("div.filters", searchBox(t("Name, email or student ID", "নাম, ইমেইল বা স্টুডেন্ট আইডি"), v => { s = v; show(); }), h("label.check", h("input", { type: "checkbox", onchange: e => { waiting = e.target.checked; show(); } }), h("span", t("Role requests only", "শুধু ভূমিকার অনুরোধ")))), list];
    },
    async reports() {
      const rows = await q(db.from("reports").select(`*,reporter:directory!reporter_id(${PERSON})`).eq("status", "open").order("created_at")); const path = { post: "/post/", question: "/question/", note: "/note/", user: "/u/" };
      const reason = { spam: t("Spam", "স্প্যাম"), copyright: t("Copyright", "কপিরাইট"), harassment: t("Harassment", "হয়রানি"), wrong: t("Wrong information", "ভুল তথ্য"), other: t("Other", "অন্যান্য") };
      return rows.length ? h("div.list", rows.map(r => h("div.list-row", icon("flag"), h("div.grow", h("strong", reason[r.reason]), r.details && h("p", r.details), metaLine(t("From ", "পাঠিয়েছেন ") + personName(r.reporter), ago(r.created_at))), button(t("View", "দেখুন"), { kind: "small", onclick: () => go(path[r.target_type] + r.target_id) }), button(t("Close report", "রিপোর্ট বন্ধ করুন"), { kind: "small quiet", onclick: () => attempt(() => q(db.from("reports").update({ status: "closed" }).eq("id", r.id))).then(draw) })))) : empty("flag", t("No open reports", "কোনো খোলা রিপোর্ট নেই"));
    },
    async complaints() {
      const rows = await q(db.from("complaints").select(`*,person:directory!user_id(${PERSON})`).order("created_at", { ascending: false }).limit(200));
      return rows.length ? h("div.stack", rows.map(c => complaintCard(c, personRow(c.person, ago(c.created_at)), form([{ name: "status", label: t("Status", "অবস্থা"), type: "select", options: Object.entries(STATUS).map(([k, f]) => [k, f()]), value: c.status, half: true }, { name: "admin_note", label: t("Note to the student", "শিক্ষার্থীকে জানান"), max: 1000, value: c.admin_note, half: true }], t("Update", "আপডেট করুন"), async v => { await q(db.from("complaints").update(v).eq("id", c.id)); draw(); })))) : empty("megaphone", t("No complaints", "কোনো অভিযোগ নেই"));
    },
    async approvals() {
      let type = "question", status = "pending"; const bar = h("div"), pickBox = h("div.filters"), list = h("div");
      const kinds = { question: [t("Questions", "প্রশ্ন"), "questions", QUESTION], note: [t("Notes and files", "নোট ও ফাইল"), "notes", NOTE], paper: [t("Papers", "পেপার"), "papers", `*,uploader:directory!owner_id(${PERSON})`] };
      const waiting = await pendingByType();
      const card = r => { const el = h("article.panel.review",
        h("div.row.between", personRow(r.uploader, ago(r.created_at)), stateTag(r)),
        type === "question" ? [h("p.exam.pre", r.body), metaLine(r.course, examName(r.exam_type), r.semester, r.teacher, r.marks && t(`Marks: ${r.marks}`, `নম্বর: ${num(r.marks)}`)), chips(r.topics), r.similar_count > 0 && h("p.repeat", t(`${r.similar_count} similar question(s) already approved`, `মিল আছে এমন ${num(r.similar_count)}টি প্রশ্ন আগেই অনুমোদিত`))]
          : [h("h2", r.title), (r.description || r.authors) && h("p.pre", linkify(r.description || r.authors)), metaLine(r.course || r.domain, r.chapter || r.department, r.semester, r.file_name), r.link && h("p", linkify(r.link))],
        r.review_note && r.status === "rejected" && h("p.muted", t("Reason: ", "কারণ: ") + r.review_note),
        h("div.row.between", r.file_path ? button(t("Check the file", "ফাইলটি দেখুন"), { kind: "small", icon: "file-text", onclick: () => openFile(r.file_path) }) : h("span.muted", t("No file attached", "কোনো ফাইল নেই")),
          reviewButtons(type, r, () => { waiting[type] = Math.max(0, waiting[type] - (r.status === "pending" ? 1 : 0)); el.remove(); show(!list.querySelector(".review")); }))); return el; };
      const show = (reload = true) => {
        fill(bar, tabs(Object.entries(kinds).map(([k, v]) => [k, v[0], waiting[k]]), type, k => { type = k; show(); }));
        if (!reload) return;
        const [, table, columns] = kinds[type];
        fill(list, pagedList((a, b) => { let c = db.from(table).select(columns).eq("status", status).order("created_at", { ascending: status === "pending" }).range(a, b); if (type === "paper") c = c.eq("privacy", "campus"); return q(c); }, card,
          empty("clipboard-check", status === "pending" ? t("Nothing is waiting", "কিছুই অপেক্ষায় নেই") : t("Nothing here", "এখানে কিছু নেই"), status === "pending" && t("New uploads will appear here for you to check.", "নতুন আপলোড এলে যাচাইয়ের জন্য এখানে দেখাবে।"))));
      };
      const sel = h("select", { "aria-label": t("Status", "অবস্থা"), onchange: e => { status = e.target.value; show(); } }, Object.entries(STATE).map(([k, v]) => h("option", { value: k }, v[2]())));
      add(pickBox, sel); show();
      return [bar, pickBox, list];
    },
    async announce() {
      const rows = await q(db.from("announcements").select("*").order("created_at", { ascending: false }).limit(20));
      return [h("section.panel", form([{ name: "category", label: t("Category", "বিভাগ"), type: "select", half: true, options: Object.entries(CATEGORY).map(([k, f]) => [k, f()]) }, { name: "event_date", label: t("Event date", "ইভেন্টের তারিখ"), type: "date", half: true }, { name: "title", label: t("Title", "শিরোনাম"), required: true, min: 3, max: 160 }, { name: "body", label: t("Message", "বার্তা"), type: "textarea", max: 2000 }, { name: "link", label: t("Link", "লিংক"), max: 390, transform: toLink }], t("Publish", "প্রকাশ করুন"), async v => { await q(db.from("announcements").insert(v)); toast(t("Published", "প্রকাশ হয়েছে")); draw(); })), h("div.stack", rows.map(a => announcement(a, draw)))];
    }
  };
  if (!Object.hasOwn(views, current)) return go("/admin");
  const draw = () => { fill(box); load(box, views[current]); };
  add(root, [pageHead(ADMIN_NAV().find(n => n[0] === "/admin" + (tab ? "/" + tab : ""))[2]), box]); draw(); refreshBadges().catch(console.warn);
};
const WAITING = { question: ["questions"], note: ["notes"], paper: ["papers", "campus"] };
async function pendingByType() {
  const out = {};
  await Promise.all(Object.entries(WAITING).map(async ([k, [table, privacy]]) => { let c = db.from(table).select("id", { count: "exact" }).eq("status", "pending").limit(1); if (privacy) c = c.eq("privacy", privacy); const { count, error } = await c; if (error) throw error; out[k] = count; }));
  return out;
}
const pendingCount = async () => Object.values(await pendingByType()).reduce((a, b) => a + b, 0);

/* ---------- User panel ---------- */
pages.panel = root => {
  const p = me.profile, box = h("div"); let state = "";
  const tile = (path, ic, label) => h("a.tile", { href: "#" + path }, icon(ic), h("span", label));
  add(root, [h("section.profile-top", avatar(p, "l"), h("div.grow", h("h1", p.full_name), metaLine(p.student_id, p.department, p.batch && t("Batch ", "ব্যাচ ") + p.batch, roleName(p.role))),
      h("div.row", button(t("View profile", "প্রোফাইল দেখুন"), { icon: "user", onclick: () => go("/u/" + uid()) }), button(t("Settings", "সেটিংস"), { icon: "settings", onclick: () => go("/settings") }))),
    h("nav.tiles", { "aria-label": t("Shortcuts", "শর্টকাট") }, tile("/saved", "bookmark", t("Saved", "সেভ করা")), tile("/requests", "inbox", t("Requests", "অনুরোধ")), tile("/complaints", "megaphone", t("Complaints", "অভিযোগ")), tile("/groups", "users", t("Study groups", "স্টাডি গ্রুপ"))),
    h("div.page-head", h("h2", t("My uploads", "আমার আপলোড")), h("div.row", button(t("Add question", "প্রশ্ন যোগ করুন"), { icon: "plus", kind: "small", onclick: () => questionDialog() }), button(t("Upload note", "নোট আপলোড করুন"), { icon: "upload", kind: "small", onclick: () => noteDialog([]) }))), box]);
  load(box, async () => {
    const mine = (table, cols, key) => q(db.from(table).select(cols).eq(key, uid()).order("created_at", { ascending: false }).limit(200));
    const [qs, ns, ps] = await Promise.all([mine("questions", "id,body,course,semester,status,review_note,created_at", "uploader_id"), mine("notes", "id,title,course,semester,status,review_note,created_at", "uploader_id"), mine("papers", "id,title,domain,privacy,status,review_note,created_at", "owner_id")]);
    const rows = [...qs.map(r => ({ ...r, table: "questions", ic: "file-question-mark", name: r.body, href: "#/question/" + r.id })), ...ns.map(r => ({ ...r, table: "notes", ic: "notebook-text", name: r.title, href: "#/note/" + r.id })), ...ps.map(r => ({ ...r, table: "papers", ic: "microscope", name: r.title, href: "#/research" }))].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const out = h("div"), count = s => rows.filter(r => r.status === s && r.privacy !== "private").length;
    const show = () => { const list = rows.filter(r => !state || (r.status === state && r.privacy !== "private"));
      fill(out, tabs([["", t("All", "সব")], ...Object.entries(STATE).map(([k, v]) => [k, v[2](), k === "approved" ? 0 : count(k)])], state, k => { state = k; show(); }),
        list.length ? h("div.list", list.map(r => h("div.list-row", icon(r.ic), h("a.grow", { href: r.href }, h("strong.two-line", r.name), metaLine(r.course || r.domain, r.semester, ago(r.created_at)), r.status === "rejected" && h("p", t("Reason: ", "কারণ: ") + r.review_note)),
          r.privacy === "private" ? h("span.tag", icon("lock"), t("Only me", "শুধু আমি")) : stateTag(r), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow(r.table, r.id, r.name.slice(0, 160), render) }))))
          : empty("upload", t("Nothing here yet", "এখানে এখনও কিছু নেই"), t("Questions, notes and papers you add will show their approval status here.", "আপনার যোগ করা প্রশ্ন, নোট ও পেপারের অনুমোদনের অবস্থা এখানে দেখাবে।"))); };
    show(); return out;
  });
};
