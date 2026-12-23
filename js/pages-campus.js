/* Routine, deadlines, rooms, complaints, proctor email, teachers, alumni, requests. */
"use strict";

const dayName = d => fmtDate(new Date(2023, 0, 1 + d), { weekday: "long" });   // 1 Jan 2023 was a Sunday
const clock = time => { const [H, M] = time.split(":"); return fmtTime(new Date(2023, 0, 1, H, M)); };
function dueIn(iso) {
  const ms = new Date(iso) - Date.now(), a = Math.abs(ms), late = ms < 0, d = Math.floor(a / 864e5), hr = Math.floor(a / 36e5), m = Math.floor(a / 6e4);
  const v = d ? t(`${d} d`, `${num(d)} দিন`) : hr ? t(`${hr} h`, `${num(hr)} ঘণ্টা`) : t(`${m} min`, `${num(m)} মিনিট`);
  return late ? t(`${v} late`, `${v} দেরি`) : t(`${v} left`, `${v} বাকি`);
}

/* ---------- Class routine ---------- */
pages.routine = root => {
  const box = h("div"), alertBtn = button("", { kind: "quiet", icon: "bell-ring" });
  const drawAlert = () => { alertBtn.hidden = !("Notification" in window); alertBtn.lastChild.textContent = window.Notification?.permission === "granted" ? t("Class alerts are on", "ক্লাস অ্যালার্ট চালু আছে") : t("Turn on class alerts", "ক্লাস অ্যালার্ট চালু করুন"); };
  alertBtn.append(h("span")); alertBtn.onclick = async () => { if (await Notification.requestPermission() === "denied") toast(t("Your browser is blocking alerts. Allow them in the site settings.", "ব্রাউজার অ্যালার্ট বন্ধ রেখেছে। সাইট সেটিংস থেকে অনুমতি দিন।"), true); drawAlert(); };
  const addClass = () => { const d = openDialog(t("Add class", "ক্লাস যোগ করুন"), form([
    { name: "course", label: t("Course", "কোর্স"), required: true, min: 2, max: 40, half: true, placeholder: "CSE221" }, { name: "room", label: t("Room", "রুম"), max: 30, half: true, placeholder: "AB4-502" },
    { name: "day", label: t("Day", "দিন"), type: "select", half: true, options: [6, 0, 1, 2, 3, 4, 5].map(i => [i, dayName(i)]), transform: Number }, { name: "start_time", label: t("Start time", "শুরুর সময়"), type: "time", required: true, half: true }, { name: "teacher", label: t("Teacher", "শিক্ষক"), max: 80 }
  ], t("Add class", "ক্লাস যোগ করুন"), async v => { await q(db.from("routine_entries").insert(v)); d.close(); routineCache = null; show(); })); };
  const show = () => load(box, async () => {
    const rows = await q(db.from("routine_entries").select("*").order("start_time"));
    if (!rows.length) return empty("calendar-days", t("Your routine is empty", "আপনার রুটিন খালি"), t("Add your classes to see them on the home page and get a reminder 15 minutes before each one.", "ক্লাস যোগ করলে হোম পেজে দেখাবে, আর প্রতিটি ক্লাসের ১৫ মিনিট আগে মনে করিয়ে দেবে।"), button(t("Add class", "ক্লাস যোগ করুন"), { icon: "plus", kind: "primary", onclick: addClass }));
    const today = new Date().getDay();
    return h("div.week", [6, 0, 1, 2, 3, 4, 5].map(d => [d, rows.filter(r => r.day === d)]).filter(([, r]) => r.length).map(([d, list]) => h("section", { class: d === today ? "today" : "" }, h("h2", dayName(d), d === today && h("span.tag.ok", t("Today", "আজ"))),
      list.map(c => h("div.class-row", h("time", clock(c.start_time)), h("div.grow", h("strong", c.course), metaLine(c.room && h("a", { href: "#/rooms/" + encodeURIComponent(c.room) }, c.room), c.teacher)), iconButton(t("Remove class", "ক্লাস মুছুন"), "trash-2", { onclick: () => removeRow("routine_entries", c.id, c.course, () => { routineCache = null; show(); }) }))))));
  });
  add(root, [pageHead(t("Class routine", "ক্লাস রুটিন"), alertBtn, button(t("Add class", "ক্লাস যোগ করুন"), { kind: "primary", icon: "plus", onclick: addClass })), box]); drawAlert(); show();
};
/** While the site is open: remind 15 minutes before each class. */
let routineCache = null; const reminded = new Set();
async function classReminder() {
  try {
    routineCache ??= await q(db.from("routine_entries").select("*"));
    const now = new Date();
    for (const c of routineCache) { if (c.day !== now.getDay()) continue; const [H, M] = c.start_time.split(":"); const left = Math.round((new Date(now).setHours(H, M, 0, 0) - now) / 6e4), key = c.id + now.toDateString();
      if (left <= 0 || left > 15 || reminded.has(key)) continue; reminded.add(key);
      const text = t(`${c.course} starts in ${left} min${c.room ? ", room " + c.room : ""}`, `${num(left)} মিনিট পর ${c.course} ক্লাস${c.room ? ", রুম " + c.room : ""}`); toast(text);
      if (window.Notification?.permission === "granted") { try { new Notification("CampusQ", { body: text }); } catch { /* not supported on this device */ } } }
  } catch (e) { console.warn(e); }
}

/* ---------- Deadlines and focus timer ---------- */
const TASKS = () => [["Assignment", t("Assignment", "অ্যাসাইনমেন্ট")], ["Quiz", t("Quiz", "কুইজ")], ["Lab report", t("Lab report", "ল্যাব রিপোর্ট")], ["Project", t("Project", "প্রজেক্ট")], ["Presentation", t("Presentation", "প্রেজেন্টেশন")], ["Other", t("Other", "অন্যান্য")]];
pages.deadlines = root => {
  const box = h("div");
  const create = () => { const d = openDialog(t("Add deadline", "ডেডলাইন যোগ করুন"), form([
    { name: "course", label: t("Course", "কোর্স"), required: true, min: 2, max: 40, half: true, placeholder: "CSE221", list: me.profile.courses }, { name: "type", label: t("Type", "ধরন"), type: "select", half: true, options: TASKS() },
    { name: "title", label: t("Title", "শিরোনাম"), required: true, min: 2, max: 160 }, { name: "due_at", label: t("Due", "জমার সময়"), type: "datetime-local", required: true, transform: v => new Date(v).toISOString() }, { name: "details", label: t("Details", "বিস্তারিত"), type: "textarea", rows: 3, max: 1000 }
  ], t("Add deadline", "ডেডলাইন যোগ করুন"), async v => { await q(db.from("deadlines").insert(v)); d.close(); show(); })); };
  const show = () => load(box, async () => {
    const rows = await q(db.from("deadlines").select("*").order("due_at"));
    if (!rows.length) return empty("alarm-clock", t("No deadlines", "কোনো ডেডলাইন নেই"), t("Add assignments, quizzes and reports so nothing slips.", "অ্যাসাইনমেন্ট, কুইজ আর রিপোর্ট যোগ করুন, যাতে কিছু বাদ না যায়।"));
    const now = Date.now(), endToday = new Date().setHours(23, 59, 59), week = now + 7 * 864e5, at = r => +new Date(r.due_at), open = rows.filter(r => !r.is_done);
    const groups = [[t("Overdue", "সময় পেরিয়ে গেছে"), open.filter(r => at(r) < now)], [t("Today", "আজ"), open.filter(r => at(r) >= now && at(r) <= endToday)], [t("Next 7 days", "আগামী ৭ দিন"), open.filter(r => at(r) > endToday && at(r) <= week)], [t("Later", "পরে"), open.filter(r => at(r) > week)], [t("Done", "শেষ"), rows.filter(r => r.is_done).reverse()]];
    return groups.filter(g => g[1].length).map(([name, list]) => [h("h2", name), h("div.list", list.map(r => h("div.list-row", { class: r.is_done ? "done" : "" },
      h("input", { type: "checkbox", checked: r.is_done, "aria-label": t("Done: ", "শেষ: ") + r.title, onchange: e => attempt(() => q(db.from("deadlines").update({ is_done: e.target.checked }).eq("id", r.id))).then(show) }),
      h("div.grow", h("strong", r.title), r.details && h("p", r.details), metaLine(r.course, TASKS().find(x => x[0] === r.type)[1], fmtDateTime(r.due_at))), !r.is_done && h("span", { class: "due" + (at(r) < now ? " late" : "") }, dueIn(r.due_at)), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("deadlines", r.id, r.title, show) }))))]);
  });
  add(root, h("div.with-rail", h("div", pageHead(t("Deadlines", "ডেডলাইন"), button(t("Add deadline", "ডেডলাইন যোগ করুন"), { kind: "primary", icon: "plus", onclick: create })), box), h("aside.rail", focusTimer()))); show();
};
const focus = { mins: 25, end: 0, left: 25 * 60, timer: null };
function focusTimer() {
  const face = h("div.timer", { role: "timer" }), start = button("", { kind: "primary" }); start.append(h("span"));
  const draw = () => { face.textContent = [Math.floor(focus.left / 60), focus.left % 60].map(n => num(n).padStart(2, num(0))).join(":"); start.lastChild.textContent = focus.timer ? t("Pause", "থামান") : t("Start", "শুরু করুন"); };
  const tick = () => { focus.left = Math.max(0, Math.round((focus.end - Date.now()) / 1000)); if (!focus.left) { clearInterval(focus.timer); focus.timer = null; focus.left = focus.mins * 60; toast(t("Time's up. Take a break.", "সময় শেষ। একটু বিরতি নিন।")); } if (face.isConnected) draw(); };
  const run = () => { focus.end = Date.now() + focus.left * 1000; focus.timer = setInterval(tick, 500); };
  if (focus.timer) { clearInterval(focus.timer); run(); }
  start.onclick = () => { if (focus.timer) { clearInterval(focus.timer); focus.timer = null; } else run(); draw(); };
  const len = h("select", { "aria-label": t("Length", "সময়কাল"), onchange: e => { clearInterval(focus.timer); focus.timer = null; focus.mins = +e.target.value; focus.left = focus.mins * 60; draw(); } }, [5, 15, 25, 45, 60].map(m => h("option", { value: m }, t(`${m} minutes`, `${num(m)} মিনিট`)))); len.value = focus.mins; draw();
  return h("section.panel.focus", h("h2", t("Focus timer", "ফোকাস টাইমার")), face, h("div.row.center", len, start));
}

/* ---------- Rooms ---------- */
pages.rooms = (root, code) => {
  let s = code ? decodeURIComponent(code) : ""; const box = h("div");
  const edit = r => { const d = openDialog(r ? t("Edit room", "রুম এডিট") : t("Add room", "রুম যোগ করুন"), form([
    { name: "code", label: t("Room number", "রুম নম্বর"), required: true, min: 2, max: 30, half: true, value: r?.code, placeholder: "AB4-502" }, { name: "floor", label: t("Floor", "তলা"), max: 20, half: true, value: r?.floor }, { name: "building", label: t("Building", "ভবন"), required: true, max: 80, value: r?.building }, { name: "directions", label: t("How to get there", "যাওয়ার পথ"), type: "textarea", max: 600, value: r?.directions }
  ], t("Save room", "রুম সেভ করুন"), async v => { await q(r ? db.from("rooms").update(v).eq("id", r.id) : db.from("rooms").insert(v)); d.close(); draw(); })); };
  const draw = () => load(box, async () => { let c = db.from("rooms").select("*").order("code").limit(200); if (term(s)) c = c.or(`code.ilike."${like(s)}",building.ilike."${like(s)}"`); const rows = await q(c);
    return rows.length ? h("div.list", rows.map(r => h("div.list-row", icon("map-pin"), h("div.grow", h("strong", r.code), metaLine(h("a", { href: "#/map/" + encodeURIComponent(r.building) }, r.building), r.floor && t("Floor ", "তলা: ") + r.floor), r.directions && h("p.pre", r.directions)), isAdmin() && [iconButton(t("Edit", "এডিট"), "pencil", { onclick: () => edit(r) }), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("rooms", r.id, r.code, draw) })]))) : empty("map-pin", s ? t("That room isn't listed", "এই রুম তালিকায় নেই") : t("No rooms listed yet", "এখনও কোনো রুম যোগ হয়নি"), t("Admins add rooms and directions here.", "রুম ও যাওয়ার পথ অ্যাডমিনরা এখানে যোগ করেন।")); });
  add(root, [backLink("/map", t("Campus map", "ক্যাম্পাস ম্যাপ")), pageHead(t("Find a room", "রুম খুঁজুন"), isAdmin() && button(t("Add room", "রুম যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => edit() })), h("div.filters", searchBox(t("Room number or building", "রুম নম্বর বা ভবন"), v => { s = v; draw(); }, s)), box]); draw();
};

/* ---------- Complaints and proctor email ---------- */
const ISSUES = { road: ["Road damage", "রাস্তা ভাঙা বা খারাপ"], lighting: ["Street lighting", "রাস্তার বাতি"], waterlogging: ["Waterlogging or drainage", "জলাবদ্ধতা বা ড্রেন"], safety: ["Safety or harassment", "নিরাপত্তা বা হয়রানি"], traffic: ["Traffic or parking", "ট্রাফিক বা পার্কিং"], other: ["Other", "অন্যান্য"] };
const STATUS = { submitted: () => t("Submitted", "জমা হয়েছে"), reviewing: () => t("Being reviewed", "দেখা হচ্ছে"), resolved: () => t("Resolved", "সমাধান হয়েছে"), rejected: () => t("Closed", "বন্ধ") };
const issueOptions = () => Object.entries(ISSUES).map(([k, v]) => [k, t(...v)]);
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
pages.complaints = root => {
  const box = h("div");
  const create = () => { const d = openDialog(t("Report a campus problem", "ক্যাম্পাসের সমস্যা জানান"), form([
    { name: "category", label: t("Problem", "সমস্যা"), type: "select", half: true, options: issueOptions() }, { name: "incident_date", label: t("Date", "তারিখ"), type: "date", required: true, half: true, value: today() }, { name: "street", label: t("Street or place", "রাস্তা বা জায়গা"), required: true, min: 2, max: 100 }, { name: "landmark", label: t("Nearby landmark", "কাছের পরিচিত জায়গা"), max: 100 },
    { name: "details", label: t("What happened", "কী হয়েছে"), type: "textarea", required: true, max: 2000 }, { name: "photo", label: t("Photo", "ছবি"), type: "file", rule: IMAGE }
  ], t("Submit complaint", "অভিযোগ জমা দিন"), async ({ photo, ...v }) => { if (photo) v.photo_path = await upload("uploads", "complaints", photo); await q(db.from("complaints").insert(v)); d.close(); toast(t("Complaint submitted", "অভিযোগ জমা হয়েছে")); show(); })); };
  const show = () => load(box, async () => { const rows = await q(db.from("complaints").select("*").eq("user_id", uid()).order("created_at", { ascending: false })); return rows.length ? h("div.stack", rows.map(c => complaintCard(c))) : empty("megaphone", t("You haven't reported anything", "আপনি এখনও কিছু জানাননি"), t("Only you and the site admins can see your complaints.", "আপনার অভিযোগ শুধু আপনি আর সাইটের অ্যাডমিন দেখতে পান।")); });
  add(root, [pageHead(t("Complaints", "অভিযোগ"), button(t("Write to the proctor", "প্রক্টরকে লিখুন"), { kind: "quiet", icon: "mail", onclick: () => go("/proctor") }), button(t("Report a problem", "সমস্যা জানান"), { kind: "primary", icon: "plus", onclick: create })), box]); show();
};
const complaintCard = (c, ...admin) => h("article.panel", h("div.row.between", h("h2", t(...ISSUES[c.category])), h("span.tag", { class: c.status === "resolved" ? "ok" : "" }, STATUS[c.status]())), metaLine(c.street, c.landmark, fmtDate(c.incident_date)), h("p.pre", c.details), c.photo_path && privateImage("uploads", c.photo_path, t("Complaint photo", "অভিযোগের ছবি")), c.admin_note && h("div.notice", icon("message-square"), h("p", c.admin_note)), admin.length ? admin : h("div", button(t("Draft email to the proctor", "প্রক্টরকে ইমেইলের খসড়া"), { kind: "small", icon: "mail", onclick: () => { draftFrom = c; go("/proctor"); } })));
let draftFrom = null;
pages.proctor = root => {
  const c = draftFrom || {}; draftFrom = null; const out = h("div");
  const write = v => {
    const p = me.profile, bn = v.lang === "bn", issue = ISSUES[v.category][bn ? 1 : 0], when = new Intl.DateTimeFormat(bn ? "bn-BD" : "en-GB", { dateStyle: "long" }).format(new Date(v.date));
    const subject = bn ? `${v.street} এলাকায় ${issue} সংক্রান্ত অভিযোগ` : `Complaint: ${issue} at ${v.street}`;
    const body = bn ? `মাননীয় প্রক্টর,\n\nআমি ${p.full_name}, ${p.department} বিভাগের শিক্ষার্থী (ব্যাচ ${p.batch || ""}, আইডি ${p.student_id || ""})। ${when} তারিখে ${v.street}${v.landmark ? ` (${v.landmark}-এর কাছে)` : ""} এলাকায় ${issue} সংক্রান্ত একটি সমস্যা দেখেছি।\n\n${v.details}\n\n${v.action ? `অনুরোধ: ${v.action}\n\n` : ""}বিষয়টি দেখে প্রয়োজনীয় ব্যবস্থা নেওয়ার জন্য বিনীত অনুরোধ জানাচ্ছি।\n\nধন্যবাদান্তে,\n${p.full_name}\n${p.email}`
      : `Dear Proctor,\n\nI am ${p.full_name}, a student of ${p.department} (batch ${p.batch || ""}, ID ${p.student_id || ""}). On ${when} I noticed a problem with ${issue.toLowerCase()} at ${v.street}${v.landmark ? `, near ${v.landmark}` : ""}.\n\n${v.details}\n\n${v.action ? `Requested action: ${v.action}\n\n` : ""}I would be grateful if you could look into this and let me know what will be done.\n\nSincerely,\n${p.full_name}\n${p.email}`;
    const s = h("input", { value: subject, "aria-label": t("Subject", "বিষয়") }), b = h("textarea", { rows: 14, "aria-label": t("Message", "মূল লেখা") }); b.value = body;
    fill(out, h("section.panel.form", h("h2", t("Your draft", "আপনার খসড়া")), s, b, h("div.row.end", button(t("Copy", "কপি করুন"), { icon: "copy", onclick: () => copyText(`${s.value}\n\n${b.value}`) }), button(t("Open in email app", "ইমেইল অ্যাপে খুলুন"), { icon: "mail", kind: "primary", onclick: () => { location.href = `mailto:${encodeURIComponent(v.to || "")}?subject=${encodeURIComponent(s.value)}&body=${encodeURIComponent(b.value)}`; } }))));
    out.scrollIntoView({ block: "start" });
  };
  add(root, [backLink("/complaints", t("Complaints", "অভিযোগ")), pageHead(t("Write to the proctor", "প্রক্টরকে লিখুন")), h("p.lead", t("This prepares an email. You send it from your own email app.", "এখানে ইমেইলের খসড়া তৈরি হয়। পাঠাবেন আপনার নিজের ইমেইল অ্যাপ থেকে।")),
    h("section.panel", form([{ name: "to", label: t("Proctor's email", "প্রক্টরের ইমেইল"), type: "email", value: CONFIG.proctorEmail, half: true }, { name: "lang", label: t("Language", "ভাষা"), type: "select", half: true, options: [["en", "English"], ["bn", "বাংলা"]] }, { name: "category", label: t("Problem", "সমস্যা"), type: "select", half: true, options: issueOptions(), value: c.category }, { name: "date", label: t("Date", "তারিখ"), type: "date", required: true, half: true, value: c.incident_date || today() },
      { name: "street", label: t("Street or place", "রাস্তা বা জায়গা"), required: true, max: 100, half: true, value: c.street }, { name: "landmark", label: t("Nearby landmark", "কাছের পরিচিত জায়গা"), max: 100, half: true, value: c.landmark }, { name: "details", label: t("What happened", "কী হয়েছে"), type: "textarea", required: true, max: 2000, value: c.details }, { name: "action", label: t("What you want done", "কী ব্যবস্থা চান"), max: 200 }], t("Write draft", "খসড়া তৈরি করুন"), async v => write(v))), out]);
};

/* ---------- Teachers, alumni, requests ---------- */
function rolePage(root, role, title, blurb, extra) {
  const f = { s: "", dept: "", open: false }, box = h("div"); let all = [];
  const mine = [...me.profile.interests, ...me.profile.skills].map(x => x.toLowerCase());
  const view = () => { const s = f.s.trim().toLowerCase(); const rows = all.filter(p => (!s || [p.full_name, p.organization, p.country, ...p.interests, ...p.skills].join(" ").toLowerCase().includes(s)) && (!f.dept || p.department === f.dept) && (!f.open || p.accepting_requests)).map(p => ({ p, common: [...new Set([...p.interests, ...p.skills])].filter(x => mine.includes(x.toLowerCase())) })).sort((a, b) => b.common.length - a.common.length || a.p.full_name.localeCompare(b.p.full_name));
    return rows.length ? h("div.list", rows.map(({ p, common }) => h("div.list-row", avatar(p), h("div.grow", personLink(p), metaLine([p.designation, p.organization].filter(Boolean).join(", "), p.department, p.country), p.office_hours && h("p", t("Office hours: ", "অফিস আওয়ার: ") + p.office_hours), chips(p.interests), common.length > 0 && h("p.match", icon("sparkles"), t("In common: ", "আপনার সাথে মিল: ") + common.join(", "))), p.accepting_requests && p.id !== uid() ? button(role === "teacher" ? t("Request a meeting", "মিটিং চান") : t("Ask for mentorship", "মেন্টরশিপ চান"), { kind: "small", onclick: () => requestDialog(p) }) : h("span.muted", t("Not taking requests", "এখন অনুরোধ নিচ্ছেন না"))))) : empty(role === "teacher" ? "graduation-cap" : "briefcase", all.length ? t("No one matches those filters", "এই ফিল্টারে কেউ নেই") : t("No one has joined yet", "এখনও কেউ যোগ দেননি"), blurb); };
  const draw = () => fill(box, view());
  add(root, [pageHead(title, button(t("My requests", "আমার অনুরোধ"), { kind: "quiet", icon: "inbox", onclick: () => go("/requests") })), extra, h("div.filters", searchBox(t("Name, field or organization", "নাম, বিষয় বা প্রতিষ্ঠান"), v => { f.s = v; draw(); }), pick(t("All departments", "সব ডিপার্টমেন্ট"), DEPARTMENTS, v => { f.dept = v; draw(); }), h("label.check", h("input", { type: "checkbox", onchange: e => { f.open = e.target.checked; draw(); } }), h("span", t("Taking requests", "অনুরোধ নিচ্ছেন")))), box]);
  load(box, async () => { all = await q(db.from("directory").select("*").eq("role", role).limit(1000)); return view(); });
}
pages.teachers = root => rolePage(root, "teacher", t("Teachers", "শিক্ষক"), t("Teachers choose this role in Settings, and an admin approves it.", "শিক্ষকেরা সেটিংস থেকে এই ভূমিকা চাইতে পারেন, অ্যাডমিন অনুমোদন করেন।"));
const STEPS = () => [["interest", t("Decide your research interest", "গবেষণার আগ্রহ ঠিক করা")], ["supervisor", t("Find a supervisor or program", "সুপারভাইজার বা প্রোগ্রাম খোঁজা")], ["language", t("Prepare for language tests", "ভাষা পরীক্ষার প্রস্তুতি")], ["lor", t("Get recommendation letters", "রিকমেন্ডেশন লেটার নেওয়া")], ["sop", t("Write and review SOP and CV", "SOP ও CV লেখা এবং রিভিউ")], ["deadline", t("Track application deadlines", "আবেদনের সময়সীমা দেখা")]];
pages.alumni = root => {
  const list = h("details.panel.checklist"), draw = () => { const done = new Set(me.settings.study_abroad); fill(list, h("summary", h("strong", t("Study abroad checklist", "বিদেশে পড়ার চেকলিস্ট")), h("span.muted", t(`${done.size} of 6 done`, `৬টির মধ্যে ${num(done.size)}টি শেষ`))), STEPS().map(([k, l]) => h("label.check", h("input", { type: "checkbox", checked: done.has(k), onchange: e => { e.target.checked ? done.add(k) : done.delete(k); attempt(async () => { await q(db.from("user_settings").update({ study_abroad: [...done] }).eq("user_id", uid())); me.settings.study_abroad = [...done]; draw(); }); } }), h("span", l)))); }; draw();
  rolePage(root, "alumni", t("Alumni", "অ্যালামনাই"), t("Alumni choose this role in Settings, and an admin approves it.", "অ্যালামনাইরা সেটিংস থেকে এই ভূমিকা চাইতে পারেন, অ্যাডমিন অনুমোদন করেন।"), list);
};
function requestDialog(p) {
  const d = openDialog(t(`Request to ${p.full_name}`, `${p.full_name}-কে অনুরোধ`), form([{ name: "topic", label: t("Topic", "বিষয়"), required: true, min: 3, max: 120, placeholder: p.role === "teacher" ? t("Thesis supervision", "থিসিস সুপারভিশন") : t("CV review", "CV রিভিউ") }, { name: "message", label: t("Message", "বার্তা"), type: "textarea", required: true, max: 1000, help: t("Say who you are, what you need, and when you're free.", "আপনি কে, কী দরকার, আর কখন সময় দিতে পারবেন লিখুন।") }], t("Send request", "অনুরোধ পাঠান"), async v => { await q(db.from("requests").insert({ to_id: p.id, ...v })); d.close(); toast(t("Request sent", "অনুরোধ পাঠানো হয়েছে")); }));
}
pages.requests = root => {
  const box = h("div"); add(root, [pageHead(t("Requests", "অনুরোধ")), box]);
  const show = () => load(box, async () => {
    const rows = await q(db.from("requests").select(`*,sender:directory!from_id(${PERSON}),target:directory!to_id(${PERSON})`).order("created_at", { ascending: false }));
    if (!rows.length) return empty("inbox", t("No requests yet", "এখনও কোনো অনুরোধ নেই"), t("Meeting and mentorship requests you send or receive appear here.", "আপনার পাঠানো বা পাওয়া মিটিং ও মেন্টরশিপের অনুরোধ এখানে থাকবে।"));
    const answer = (r, status) => { const d = openDialog(status === "accepted" ? t("Accept request", "অনুরোধ গ্রহণ করুন") : t("Decline request", "অনুরোধ ফিরিয়ে দিন"), form([{ name: "reply", label: t("Reply", "উত্তর"), type: "textarea", max: 1000, rows: 3 }], status === "accepted" ? t("Accept", "গ্রহণ করুন") : t("Decline", "ফিরিয়ে দিন"), async v => { await q(db.from("requests").update({ status, reply: v.reply }).eq("id", r.id)); d.close(); show(); }), "narrow"); };
    const name = { pending: t("Waiting", "অপেক্ষায়"), accepted: t("Accepted", "গৃহীত"), declined: t("Declined", "গৃহীত হয়নি") };
    const card = r => { const inbound = r.to_id === uid(); return h("article.panel", h("div.row.between", personRow(inbound ? r.sender : r.target, ago(r.created_at)), h("span.tag", { class: r.status === "accepted" ? "ok" : "" }, name[r.status])), h("h3", r.topic), h("p.pre", r.message), r.reply && h("div.notice", icon("message-square"), h("p", r.reply)), r.status === "pending" && h("div.row.end", inbound ? [button(t("Decline", "ফিরিয়ে দিন"), { kind: "quiet", onclick: () => answer(r, "declined") }), button(t("Accept", "গ্রহণ করুন"), { kind: "primary", onclick: () => answer(r, "accepted") })] : button(t("Withdraw", "তুলে নিন"), { kind: "quiet", onclick: () => attempt(() => q(db.from("requests").delete().eq("id", r.id))).then(show) }))); };
    const inbox = rows.filter(r => r.to_id === uid()), sent = rows.filter(r => r.from_id === uid());
    return [inbox.length > 0 && [h("h2", t("Received", "পাওয়া")), h("div.stack", inbox.map(card))], sent.length > 0 && [h("h2", t("Sent", "পাঠানো")), h("div.stack", sent.map(card))]];
  }); show();
};
