/* Medical center: doctors, online serials, pharmacy stock, ambulance, emergency, referrals. */
"use strict";

const MED_TABS = () => [
  ["doctors", "stethoscope", t("Doctors", "ডাক্তার")],
  ["serials", "calendar-check", t("My serials", "আমার সিরিয়াল")],
  ["pharmacy", "pill", t("Pharmacy", "ফার্মেসি")],
  ["ambulance", "ambulance", t("Ambulance", "অ্যাম্বুলেন্স")],
  ["emergency", "siren", t("Emergency", "জরুরি")],
  ["blood", "droplet", t("Blood bank", "ব্লাড ব্যাংক")],
  ["wellbeing", "brain", t("Mental health", "মানসিক স্বাস্থ্য")],
  ["hospitals", "hospital", t("Hospitals", "হাসপাতাল")]
];
const docName = d => (LANG === "bn" && d.name_bn) || d.name;
const specName = d => (LANG === "bn" && d.specialty_bn) || d.specialty;
const APPT = { booked: ["clock", "", () => t("Booked", "বুকড")], serving: ["bell-ring", "ok", () => t("Now serving", "এখন চলছে")], done: ["circle-check", "", () => t("Seen", "দেখানো হয়েছে")], missed: ["circle-x", "warn", () => t("Missed", "মিস")], cancelled: ["circle-x", "bad", () => t("Cancelled", "বাতিল")] };
const MED_STOCK = { in_stock: ["circle-check", "ok", () => t("In stock", "স্টকে আছে")], low: ["triangle-alert", "warn", () => t("Running low", "কমে এসেছে")], out: ["circle-x", "bad", () => t("Out of stock", "নেই")] };
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const AVAIL = { available: ["ok", () => t("Available now", "এখন আছেন")], busy: ["warn", () => t("Busy", "ব্যস্ত")], by_appointment: ["", () => t("By appointment", "অ্যাপয়েন্টমেন্টে")], off: ["bad", () => t("Off today", "আজ নেই")] };
const reqStatus = { pending: () => t("Waiting", "অপেক্ষায়"), scheduled: () => t("Scheduled", "সময় দেওয়া হয়েছে"), done: () => t("Done", "শেষ"), cancelled: () => t("Cancelled", "বাতিল") };

/** Server messages for booking, shown in the person's language. */
function medError(e) {
  const m = String(e?.message || e || "");
  const map = [
    [/already have a serial/i, t("You already have a serial for this doctor that day.", "ঐ দিনে এই ডাক্তারের জন্য আপনার সিরিয়াল আগে থেকেই আছে।")],
    [/full/i, t("All serials for that day are full. Try another day.", "ঐ দিনের সব সিরিয়াল শেষ। অন্য দিন দেখুন।")],
    [/not available/i, t("This doctor isn't available right now.", "এই ডাক্তার এখন নেই।")],
    [/closed/i, t("Online serials are closed for this doctor.", "এই ডাক্তারের অনলাইন সিরিয়াল বন্ধ।")],
    [/later date|within 30/i, t("Pick a date from today up to 30 days ahead.", "আজ থেকে ৩০ দিনের মধ্যে একটি তারিখ দিন।")]
  ];
  for (const [re, msg] of map) if (re.test(m)) return msg;
  return errorText(e);
}
const callLink = (label, phone, kind = "primary") => h("a.btn", { class: kind, href: "tel:" + String(phone).replace(/[^+0-9]/g, ""), onclick: () => {} }, icon("phone"), h("span", label || phone));

pages.medical = (root, arg) => {
  const tab = MED_TABS().some(x => x[0] === arg) ? arg : "doctors";
  const bar = h("div"), box = h("div");
  const drawBar = () => fill(bar, h("div.tabs.med-tabs", { role: "tablist" }, MED_TABS().map(([k, ic, label]) =>
    h("button", { type: "button", role: "tab", "aria-selected": String(k === tab), onclick: () => go("/medical/" + k) }, icon(ic), h("span", label), k === "serials" && badge("appointments")))));
  add(root, [h("header.page-head", h("h1", h("span.page-ic", icon("heart-pulse")), t("Medical center", "মেডিকেল সেন্টার")), h("a.btn.quiet", { href: "#/medical/emergency" }, icon("siren"), h("span", t("Emergency", "জরুরি")))), bar, box]);
  drawBar();
  ({ doctors: doctorsTab, serials: serialsTab, pharmacy: pharmacyTab, ambulance: ambulanceTab, emergency: emergencyTab, hospitals: hospitalsTab, blood: bloodTab, wellbeing: wellbeingTab })[tab](box);
};
function badge(key) { const n = badges[key] || 0; return n ? h("b.count", num(n)) : null; }

/* ---------- Doctors ---------- */
const DOC_SELECT = "*,schedules:doctor_schedules(*)";
function doctorsTab(box) {
  let s = "", spec = ""; const list = h("div"), bar = h("div.filters"); let specs = [];
  const draw = () => fill(list, pagedList((a, b) => {
    let c = db.from("doctors").select(DOC_SELECT).order("sort").order("name").range(a, b);
    if (term(s)) c = c.or(`name.ilike."${like(s)}",specialty.ilike."${like(s)}",specialty_bn.ilike."${like(s)}"`);
    if (spec) c = c.eq("specialty", spec);
    return q(c);
  }, doctorCard, empty("stethoscope", t("No doctors listed yet", "এখনও কোনো ডাক্তার যোগ হয়নি"), isAdmin() ? t("Add the campus doctors and their sitting times.", "ক্যাম্পাসের ডাক্তার ও তাঁদের বসার সময় যোগ করুন।") : t("The medical center hasn't added doctors yet.", "মেডিকেল সেন্টার এখনও ডাক্তার যোগ করেনি।"), isAdmin() && button(t("Add doctor", "ডাক্তার যোগ করুন"), { icon: "plus", onclick: () => editDoctor(null, draw) })), "stack"));
  const drawBar = () => fill(bar, searchBox(t("Doctor name or specialty", "ডাক্তারের নাম বা বিশেষত্ব"), v => { s = v; draw(); }, s), specs.length > 0 && pick(t("All specialties", "সব বিশেষত্ব"), specs, v => { spec = v; draw(); }, spec));
  fill(box, isAdmin() && h("div.row.end.mb", button(t("Add doctor", "ডাক্তার যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => editDoctor(null, draw) })), bar, list);
  drawBar(); draw();
  q(db.from("doctors").select("specialty").not("specialty", "is", null).limit(1000)).then(d => { specs = [...new Set(d.map(x => x.specialty))].sort(); drawBar(); }).catch(console.error);
}
function docPhoto(d) {
  const el = h("span.doc-photo", icon("stethoscope"));
  if (d.photo_path) el.append(h("img", { src: db.storage.from("avatars").getPublicUrl(d.photo_path).data.publicUrl, alt: "", loading: "lazy", onerror: e => e.target.remove() }));
  return el;
}
function scheduleList(schedules) {
  if (!schedules || !schedules.length) return h("p.muted", t("Sitting times not set yet.", "বসার সময় এখনও দেওয়া হয়নি।"));
  const rows = [...schedules].sort((a, b) => a.day - b.day || a.start_time.localeCompare(b.start_time));
  return h("ul.sched", rows.map(x => h("li", icon("clock"), h("span", h("strong", dayName(x.day)), clock(x.start_time) + (x.end_time ? " – " + clock(x.end_time) : ""), (x.room ? ", " + t("Room ", "রুম ") + x.room : ""), x.note && h("small", x.note)))));
}
function doctorCard(d) {
  const card = h("article.panel.doctor",
    h("div.doctor-top", docPhoto(d),
      h("div.grow", h("h2", docName(d)), specName(d) && h("p.spec", specName(d)), d.degrees && h("p.muted", d.degrees),
        metaLine(d.room && t("Room ", "রুম ") + d.room, d.phone)),
      isAdmin() && menu([
        { icon: "pencil", label: t("Edit", "এডিট"), run: () => editDoctor(d, () => reloadMedical()) },
        { icon: "clock", label: t("Sitting times", "বসার সময়"), run: () => scheduleDialog(d, () => reloadMedical()) },
        { icon: "list-ordered", label: t("Today's queue", "আজকের সিরিয়াল"), run: () => queueDialog(d) },
        { icon: d.accepting ? "pause" : "play", label: d.accepting ? t("Stop online serials", "অনলাইন সিরিয়াল বন্ধ") : t("Allow online serials", "অনলাইন সিরিয়াল চালু"), run: () => attempt(() => q(db.from("doctors").update({ accepting: !d.accepting }).eq("id", d.id))).then(reloadMedical) },
        { icon: "trash-2", danger: true, label: t("Delete", "মুছুন"), run: () => removeRow("doctors", d.id, docName(d), reloadMedical) }
      ])),
    d.bio && h("p.pre", d.bio),
    h("div.sched-wrap", scheduleList(d.schedules)),
    h("div.row.between.doctor-foot",
      d.is_active && d.accepting ? button(t("Book a serial", "সিরিয়াল নিন"), { kind: "primary", icon: "calendar-plus", onclick: () => bookDialog(d) }) : h("span.tag", icon("ban"), t("Online serial off", "অনলাইন সিরিয়াল বন্ধ")),
      isAdmin() && button(t("Today's queue", "আজকের সিরিয়াল"), { kind: "small", icon: "list-ordered", onclick: () => queueDialog(d) })));
  return card;
}
function reloadMedical() { if (route()[0] === "medical") render(); }

function editDoctor(d, after) {
  const photo = { path: d?.photo_path || null };
  const fileRow = h("div.field", h("label", t("Photo", "ছবি"), h("small", t("optional", "ঐচ্ছিক"))), (() => {
    const input = h("input", { type: "file", accept: IMAGE.types.join(",") });
    input.onchange = () => { const f = input.files[0]; if (!f) return; const bad = checkFile(f, IMAGE); if (bad) { input.value = ""; toast(bad, true); } };
    photo.input = input; return input;
  })());
  const dlg = openDialog(d ? t("Edit doctor", "ডাক্তার এডিট") : t("Add doctor", "ডাক্তার যোগ করুন"), form([
    { name: "name", label: t("Name in English", "ইংরেজি নাম"), required: true, min: 2, max: 100, value: d?.name, half: true },
    { name: "name_bn", label: t("Name in Bangla", "বাংলা নাম"), max: 100, value: d?.name_bn, half: true },
    { name: "specialty", label: t("Specialty (English)", "বিশেষত্ব (ইংরেজি)"), max: 100, value: d?.specialty, half: true, placeholder: "Medicine, Dental" },
    { name: "specialty_bn", label: t("Specialty (Bangla)", "বিশেষত্ব (বাংলা)"), max: 100, value: d?.specialty_bn, half: true },
    { name: "degrees", label: t("Degrees", "ডিগ্রি"), max: 200, value: d?.degrees, placeholder: "MBBS, BDS" },
    { name: "room", label: t("Room", "রুম"), max: 30, value: d?.room, half: true },
    { name: "phone", label: t("Phone", "ফোন"), type: "tel", max: 24, value: d?.phone, half: true },
    { name: "daily_limit", label: t("Serials per day", "দিনে সর্বোচ্চ সিরিয়াল"), type: "number", inputmode: "numeric", value: d?.daily_limit, half: true, help: t("Leave empty for no limit", "সীমা না দিলে খালি রাখুন"), transform: v => (v ? Math.min(500, Math.max(1, parseInt(v, 10))) : null) },
    { name: "bio", label: t("About", "পরিচিতি"), type: "textarea", rows: 2, max: 600, value: d?.bio },
    { name: "accepting", label: t("Take online serials", "অনলাইন সিরিয়াল নিন"), type: "checkbox", value: d ? d.accepting : true },
    fileRow
  ], t("Save doctor", "সেভ করুন"), async v => {
    const f = photo.input.files[0];
    if (f) { const bad = checkFile(f, IMAGE); if (bad) throw new Error(bad); v.photo_path = await upload("avatars", "doctor", f); }
    else if (d) v.photo_path = photo.path;
    await q(d ? db.from("doctors").update(v).eq("id", d.id) : db.from("doctors").insert(v));
    if (f && d?.photo_path && d.photo_path !== v.photo_path) db.storage.from("avatars").remove([d.photo_path]);
    dlg.close(); toast(t("Saved", "সেভ হয়েছে")); after();
  }));
}
function scheduleDialog(d, after) {
  const box = h("div");
  const show = () => load(box, async () => {
    const rows = await q(db.from("doctor_schedules").select("*").eq("doctor_id", d.id).order("day").order("start_time"));
    return [rows.length ? scheduleList(rows.map(r => ({ ...r }))) : h("p.muted", t("No sitting times yet.", "এখনও কোনো সময় নেই।")),
      h("div.list.flush", rows.map(r => h("div.list-row", icon("clock"), h("span.grow", dayName(r.day) + ", " + clock(r.start_time) + (r.end_time ? " – " + clock(r.end_time) : "")), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => attempt(() => q(db.from("doctor_schedules").delete().eq("id", r.id))).then(() => { show(); after(); }) })))),
      h("h3", t("Add a sitting time", "নতুন সময় যোগ করুন")),
      form([
        { name: "day", label: t("Day", "দিন"), type: "select", half: true, options: [6, 0, 1, 2, 3, 4, 5].map(i => [i, dayName(i)]), transform: Number },
        { name: "room", label: t("Room", "রুম"), max: 30, half: true, value: d.room },
        { name: "start_time", label: t("From", "শুরু"), type: "time", required: true, half: true },
        { name: "end_time", label: t("To", "শেষ"), type: "time", half: true },
        { name: "note", label: t("Note", "নোট"), max: 120 }
      ], t("Add time", "যোগ করুন"), async v => { await q(db.from("doctor_schedules").insert({ ...v, doctor_id: d.id })); show(); after(); })];
  });
  openDialog(t("Sitting times", "বসার সময়") + " — " + docName(d), box); show();
}
function bookDialog(d) {
  const info = h("div.book-info", scheduleList(d.schedules));
  const dlg = openDialog(t("Book a serial", "সিরিয়াল নিন") + " — " + docName(d), [info, form([
    { name: "date", label: t("Date", "তারিখ"), type: "date", required: true, value: today(), min: today() },
    { name: "reason", label: t("What's the problem?", "কী সমস্যা?"), type: "textarea", rows: 3, max: 500, help: t("Only you and the medical center can see this. Leave empty if you prefer.", "এটা শুধু আপনি ও মেডিকেল সেন্টার দেখবে। না চাইলে খালি রাখুন।") }
  ], t("Get serial", "সিরিয়াল নিন"), async v => {
    let row;
    try { row = await q(db.rpc("book_appointment", { p_doctor: d.id, p_date: v.date, p_reason: v.reason })); }
    catch (e) { throw new Error(medError(e)); }
    dlg.close();
    refreshBadges().catch(() => {});
    openDialog(t("Your serial", "আপনার সিরিয়াল"), h("div.serial-done", icon("circle-check"),
      h("p.big", "#" + num(row.serial)), h("p", t(`Serial ${row.serial} with ${docName(d)} on ${fmtDate(row.date)}.`, `${fmtDate(row.date)} তারিখে ${docName(d)}-এর কাছে আপনার সিরিয়াল ${num(row.serial)}।`)),
      h("p.muted", t("Track your turn under My serials.", "আপনার পালা দেখুন “আমার সিরিয়াল”-এ।")),
      button(t("See my serials", "আমার সিরিয়াল দেখুন"), { kind: "primary", onclick: () => { document.querySelector("dialog.dialog")?.close(); go("/medical/serials"); } })), "narrow");
  })]);
}

/* ---------- My serials (live tracking) ---------- */
function serialsTab(box) {
  const draw = () => load(box, async () => {
    const rows = await q(db.from("appointments").select("*,doctor:doctors(id,name,name_bn,room,phone)").eq("user_id", uid()).gte("date", today()).order("date").order("serial"));
    const active = rows.filter(r => ["booked", "serving"].includes(r.status));
    const past = rows.filter(r => !["booked", "serving"].includes(r.status));
    if (!active.length && !past.length) return empty("calendar-check", t("No serials yet", "কোনো সিরিয়াল নেই"), t("Pick a doctor and book your turn online.", "ডাক্তার বেছে অনলাইনে সিরিয়াল নিন।"), button(t("See doctors", "ডাক্তার দেখুন"), { kind: "primary", onclick: () => go("/medical/doctors") }));
    const cards = await Promise.all(active.map(async r => {
      const board = (await q(db.rpc("appointment_board", { p_doctor: r.doctor.id, p_date: r.date })))[0] || { now_serving: 0 };
      const ns = board.now_serving || 0, ahead = Math.max(0, r.serial - ns), mine = r.status === "serving" || r.serial === ns;
      return h("article.panel.serial-card", { class: mine ? "live" : "" },
        h("div.row.between", h("div", h("h2", docName(r.doctor)), metaLine(fmtDate(r.date), r.doctor.room && t("Room ", "রুম ") + r.doctor.room)), h("span.tag", { class: APPT[r.status][1] }, icon(APPT[r.status][0]), APPT[r.status][2]())),
        h("div.serial-grid",
          h("div.serial-box", h("span.lbl", t("Your serial", "আপনার সিরিয়াল")), h("span.v", num(r.serial))),
          h("div.serial-box", h("span.lbl", t("Now serving", "এখন চলছে")), h("span.v", ns ? num(ns) : "—")),
          h("div.serial-box.wide", mine ? h("span.v.go", t("It's your turn", "এখন আপনার পালা")) : h("span.v", t(`${ahead} ahead of you`, `আপনার আগে ${num(ahead)} জন`)))),
        r.reason && h("p.muted", t("Reason: ", "কারণ: ") + r.reason),
        r.status === "booked" && h("div.row.end", button(t("Cancel serial", "সিরিয়াল বাতিল"), { kind: "danger small", icon: "x", onclick: () => confirmDialog(t("Cancel this serial?", "সিরিয়াল বাতিল করবেন?"), docName(r.doctor) + ", " + fmtDate(r.date), t("Cancel serial", "বাতিল করুন")).then(ok => ok && attempt(() => q(db.rpc("cancel_appointment", { p_id: r.id })), t("Cancelled", "বাতিল হয়েছে")).then(() => { refreshBadges().catch(() => {}); draw(); })) })));
    }));
    return [active.length ? [h("div.row.between.mb", h("h2", t("Upcoming", "আসন্ন")), button(t("Refresh", "রিফ্রেশ"), { kind: "quiet small", icon: "rotate-cw", onclick: draw })), h("div.stack", cards)] : null,
      past.length ? [h("h2.mt", t("Past", "আগের")), h("div.list", past.map(r => h("div.list-row", icon(APPT[r.status][0]), h("div.grow", h("strong", docName(r.doctor)), metaLine(fmtDate(r.date), t("Serial ", "সিরিয়াল ") + num(r.serial))), h("span.tag", { class: APPT[r.status][1] }, APPT[r.status][2]()))))] : null];
  });
  draw();
  const timer = setInterval(() => { if (route()[0] === "medical" && route()[1] === "serials") draw(); }, 25000);
  onLeave(() => clearInterval(timer));
}

/* ---------- Admin queue (tracking board) ---------- */
function queueDialog(d) {
  let date = today(); const box = h("div"), head = h("div");
  const show = () => {
    fill(head, h("div.row.between", h("div.book-info", scheduleList(d.schedules)), h("input", { type: "date", value: date, "aria-label": t("Date", "তারিখ"), onchange: e => { date = e.target.value || today(); show(); } })));
    load(box, async () => {
      const [board, rows] = await Promise.all([
        q(db.rpc("appointment_board", { p_doctor: d.id, p_date: date })),
        q(db.from("appointments").select("*,student:directory!user_id(id,full_name,department)").eq("doctor_id", d.id).eq("date", date).order("serial"))
      ]);
      const b = board[0] || { now_serving: 0, waiting: 0, total: 0 };
      const live = rows.filter(r => !["cancelled"].includes(r.status));
      const btn = (r, status, label, kind) => button(label, { kind: "small " + kind, onclick: () => attempt(() => q(db.rpc("set_appointment_status", { p_id: r.id, p_status: status }))).then(show) });
      return [
        h("div.queue-board", h("div.qb", h("span.lbl", t("Now serving", "এখন চলছে")), h("span.v", b.now_serving ? num(b.now_serving) : "—")), h("div.qb", h("span.lbl", t("Waiting", "অপেক্ষায়")), h("span.v", num(b.waiting))), h("div.qb", h("span.lbl", t("Total", "মোট")), h("span.v", num(b.total)))),
        h("div.row", button(t("Call next", "পরের জন ডাকুন"), { kind: "primary", icon: "bell-ring", onclick: () => attempt(() => q(db.rpc("call_next", { p_doctor: d.id, p_date: date })), t("Called the next serial", "পরের সিরিয়াল ডাকা হয়েছে")).then(show) }), date !== today() && h("span.muted", t("Not today", "আজকের নয়"))),
        live.length ? h("div.list", live.map(r => h("div.list-row", { class: r.status === "serving" ? "unread" : "" },
          h("span.serial-no", num(r.serial)),
          h("div.grow", h("strong", r.student?.full_name || t("Member", "সদস্য")), metaLine(r.student?.department, h("span.tag", { class: APPT[r.status][1] }, APPT[r.status][2]())), r.reason && h("p.one-line", r.reason)),
          r.status === "booked" && btn(r, "serving", t("Serve", "ডাকুন"), "primary"),
          r.status === "serving" && btn(r, "done", t("Done", "শেষ"), "primary"),
          ["booked", "serving"].includes(r.status) && btn(r, "missed", t("Missed", "মিস"), "quiet"),
          ["booked", "serving"].includes(r.status) && btn(r, "cancelled", t("Cancel", "বাতিল"), "quiet")))) : empty("list-ordered", t("No serials for this day", "এই দিনে কোনো সিরিয়াল নেই"))];
    });
  };
  openDialog(t("Serial queue", "সিরিয়াল তালিকা") + " — " + docName(d), [head, box], "wide"); show();
}

/* ---------- Pharmacy ---------- */
function pharmacyTab(box) {
  let s = "", cat = "", st = ""; const list = h("div"), bar = h("div.filters"); let cats = [];
  const draw = () => fill(list, pagedList((a, b) => {
    let c = db.from("medicines").select("*").order("name").range(a, b);
    if (term(s)) c = c.or(`name.ilike."${like(s)}",generic.ilike."${like(s)}"`);
    if (cat) c = c.eq("category", cat);
    if (st) c = c.eq("status", st);
    return q(c);
  }, medRow, empty("pill", t("No medicines listed", "কোনো ওষুধ নেই"), isAdmin() ? t("Add the store's medicines and keep their stock updated.", "স্টোরের ওষুধ যোগ করুন ও স্টক হালনাগাদ রাখুন।") : t("The medical center hasn't added the stock list yet.", "মেডিকেল সেন্টার এখনও স্টক তালিকা দেয়নি।"), isAdmin() && button(t("Add medicine", "ওষুধ যোগ করুন"), { icon: "plus", onclick: () => editMedicine(null, draw) })), "list"));
  const drawBar = () => fill(bar, searchBox(t("Medicine or generic name", "ওষুধ বা জেনেরিক নাম"), v => { s = v; draw(); }, s), cats.length > 0 && pick(t("All kinds", "সব ধরন"), cats, v => { cat = v; draw(); }, cat), pick(t("Any stock", "সব স্টক"), Object.entries(MED_STOCK).map(([k, v]) => [k, v[2]()]), v => { st = v; draw(); }, st));
  fill(box, h("p.hint", icon("info"), t("This shows what the store has, not what to take. For dose and use, ask the doctor or pharmacist.", "এখানে স্টোরে কী আছে তা দেখায়, কী খেতে হবে তা নয়। ডোজ ও ব্যবহারের জন্য ডাক্তার বা ফার্মাসিস্টের পরামর্শ নিন।")),
    isAdmin() && h("div.row.end.mb", button(t("Add medicine", "ওষুধ যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => editMedicine(null, draw) })), bar, list);
  drawBar(); draw();
  q(db.from("medicines").select("category").not("category", "is", null).limit(1000)).then(d => { cats = [...new Set(d.map(x => x.category))].sort(); drawBar(); }).catch(console.error);
}
function medRow(m) {
  const set = status => attempt(() => q(db.from("medicines").update({ status, updated_at: new Date().toISOString() }).eq("id", m.id))).then(reloadMedical);
  const sel = isAdmin() && (() => { const s = h("select.slim", { "aria-label": t("Stock of ", "স্টক: ") + m.name, onchange: e => set(e.target.value) }, Object.entries(MED_STOCK).map(([k, v]) => h("option", { value: k }, v[2]()))); s.value = m.status; return s; })();
  return h("div.list-row", icon("pill"),
    h("div.grow", h("strong", m.name), metaLine([m.strength, m.form].filter(Boolean).join(" "), m.generic, m.category), m.note && h("p.one-line", m.note)),
    isAdmin() ? [sel, iconButton(t("Edit", "এডিট"), "pencil", { onclick: () => editMedicine(m, reloadMedical) }), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("medicines", m.id, m.name, reloadMedical) })]
      : h("span.tag", { class: MED_STOCK[m.status][1] }, icon(MED_STOCK[m.status][0]), MED_STOCK[m.status][2]()));
}
function editMedicine(m, after) {
  const dlg = openDialog(m ? t("Edit medicine", "ওষুধ এডিট") : t("Add medicine", "ওষুধ যোগ করুন"), form([
    { name: "name", label: t("Name", "নাম"), required: true, max: 120, value: m?.name, placeholder: "Napa" },
    { name: "generic", label: t("Generic name", "জেনেরিক নাম"), max: 120, value: m?.generic, half: true, placeholder: "Paracetamol" },
    { name: "category", label: t("Kind", "ধরন"), max: 60, value: m?.category, half: true, placeholder: t("Painkiller", "ব্যথানাশক") },
    { name: "strength", label: t("Strength", "শক্তি"), max: 40, value: m?.strength, half: true, placeholder: "500 mg" },
    { name: "form", label: t("Form", "ধরন"), max: 40, value: m?.form, half: true, placeholder: t("Tablet", "ট্যাবলেট") },
    { name: "status", label: t("Stock", "স্টক"), type: "select", half: true, options: Object.entries(MED_STOCK).map(([k, v]) => [k, v[2]()]), value: m?.status },
    { name: "quantity", label: t("Quantity", "পরিমাণ"), type: "number", inputmode: "numeric", half: true, value: m?.quantity, transform: v => (v ? Math.max(0, parseInt(v, 10)) : null) },
    { name: "note", label: t("Note", "নোট"), max: 300, value: m?.note }
  ], t("Save", "সেভ করুন"), async v => { v.updated_at = new Date().toISOString(); await q(m ? db.from("medicines").update(v).eq("id", m.id) : db.from("medicines").insert(v)); dlg.close(); toast(t("Saved", "সেভ হয়েছে")); after(); }));
}

/* ---------- Ambulance ---------- */
function ambulanceTab(box) {
  const list = h("div");
  const draw = () => load(list, async () => {
    const rows = await q(db.from("ambulances").select("*").order("sort").order("label"));
    if (!rows.length) return empty("ambulance", t("No ambulance listed", "কোনো অ্যাম্বুলেন্স নেই"), isAdmin() ? t("Add the campus ambulance numbers.", "ক্যাম্পাসের অ্যাম্বুলেন্স নম্বর যোগ করুন।") : t("Call the emergency numbers if you need help now.", "এখনই দরকার হলে জরুরি নম্বরে কল করুন।"), isAdmin() ? button(t("Add ambulance", "অ্যাম্বুলেন্স যোগ করুন"), { icon: "plus", onclick: () => editAmbulance(null, draw) }) : button(t("Emergency numbers", "জরুরি নম্বর"), { onclick: () => go("/medical/emergency") }));
    return h("div.stack", rows.map(r => h("article.panel.ambu", h("div.row.between",
      h("div.person", h("span.ambu-ic", icon("ambulance")), h("div", h("h2", r.label), metaLine(r.driver, r.is_available ? h("span.tag.ok", icon("circle-check"), t("Available", "আছে")) : h("span.tag.warn", t("On a call", "ব্যস্ত")), r.note))),
      h("div.row", callLink(r.phone, r.phone), isAdmin() && [iconButton(t("Edit", "এডিট"), "pencil", { onclick: () => editAmbulance(r, draw) }), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("ambulances", r.id, r.label, draw) })])))));
  });
  fill(box, isAdmin() && h("div.row.end.mb", button(t("Add ambulance", "অ্যাম্বুলেন্স যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => editAmbulance(null, draw) })), list); draw();
}
function editAmbulance(r, after) {
  const dlg = openDialog(r ? t("Edit ambulance", "অ্যাম্বুলেন্স এডিট") : t("Add ambulance", "অ্যাম্বুলেন্স যোগ করুন"), form([
    { name: "label", label: t("Name", "নাম"), required: true, min: 2, max: 60, value: r?.label, placeholder: t("Campus Ambulance", "ক্যাম্পাস অ্যাম্বুলেন্স") },
    { name: "phone", label: t("Phone", "ফোন"), type: "tel", required: true, max: 24, value: r?.phone, half: true },
    { name: "driver", label: t("Driver", "চালক"), max: 80, value: r?.driver, half: true },
    { name: "note", label: t("Note", "নোট"), max: 200, value: r?.note },
    { name: "is_available", label: t("Available now", "এখন আছে"), type: "checkbox", value: r ? r.is_available : true }
  ], t("Save", "সেভ করুন"), async v => { await q(r ? db.from("ambulances").update(v).eq("id", r.id) : db.from("ambulances").insert(v)); dlg.close(); toast(t("Saved", "সেভ হয়েছে")); after(); }));
}

/* ---------- Emergency ---------- */
const EMERGENCY = { medical: ["heart-pulse", () => t("Medical", "চিকিৎসা")], ambulance: ["ambulance", () => t("Ambulance", "অ্যাম্বুলেন্স")], fire: ["flame", () => t("Fire", "আগুন")], police: ["shield", () => t("Police", "পুলিশ")], security: ["shield-check", () => t("Campus security", "ক্যাম্পাস নিরাপত্তা")], other: ["phone", () => t("Other", "অন্যান্য")] };
function emergencyTab(box) {
  const list = h("div");
  const draw = () => load(list, async () => {
    const rows = await q(db.from("emergency_contacts").select("*").order("sort").order("name"));
    const grid = rows.length && h("div.emergency-grid", rows.map(r => h("div.emergency-card", { class: "cat-" + r.category },
      h("div.em-top", h("span.em-ic", icon(EMERGENCY[r.category]?.[0] || "phone")), isAdmin() && h("div.row", iconButton(t("Edit", "এডিট"), "pencil", { onclick: () => editEmergency(r, draw) }), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("emergency_contacts", r.id, r.name, draw) }))),
      h("h2", (LANG === "bn" && r.name_bn) || r.name), h("p.em-num", r.phone), r.note && h("p.muted", r.note),
      callLink(t("Call now", "কল করুন"), r.phone, "primary block"))));
    return [h("div.notice.bad", icon("triangle-alert"), h("p", t("In a serious emergency, call right away. These are quick-dial numbers, not medical advice.", "গুরুতর অবস্থায় সঙ্গে সঙ্গে কল করুন। এগুলো শুধু নম্বর, চিকিৎসা পরামর্শ নয়।"))),
      isAdmin() && h("div.row.end.mb", button(t("Add number", "নম্বর যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => editEmergency(null, draw) })),
      grid || empty("siren", t("No numbers added yet", "কোনো নম্বর যোগ হয়নি"), isAdmin() && t("Add the medical center, ambulance and security numbers.", "মেডিকেল সেন্টার, অ্যাম্বুলেন্স ও নিরাপত্তা নম্বর যোগ করুন।"))];
  });
  add(box, list); draw();
}
function editEmergency(r, after) {
  const dlg = openDialog(r ? t("Edit number", "নম্বর এডিট") : t("Add number", "নম্বর যোগ করুন"), form([
    { name: "name", label: t("Name in English", "ইংরেজি নাম"), required: true, min: 2, max: 80, value: r?.name, half: true },
    { name: "name_bn", label: t("Name in Bangla", "বাংলা নাম"), max: 80, value: r?.name_bn, half: true },
    { name: "phone", label: t("Phone", "ফোন"), type: "tel", required: true, max: 24, value: r?.phone, half: true },
    { name: "category", label: t("Kind", "ধরন"), type: "select", half: true, options: Object.entries(EMERGENCY).map(([k, v]) => [k, v[1]()]), value: r?.category },
    { name: "note", label: t("Note", "নোট"), max: 200, value: r?.note }
  ], t("Save", "সেভ করুন"), async v => { await q(r ? db.from("emergency_contacts").update(v).eq("id", r.id) : db.from("emergency_contacts").insert(v)); dlg.close(); toast(t("Saved", "সেভ হয়েছে")); after(); }));
}

/* ---------- Referral hospitals ---------- */
function hospitalsTab(box) {
  const list = h("div");
  const draw = () => load(list, async () => {
    const rows = await q(db.from("referral_hospitals").select("*").order("sort").order("name"));
    return [isAdmin() && h("div.row.end.mb", button(t("Add hospital", "হাসপাতাল যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => editHospital(null, draw) })),
      rows.length ? h("div.stack", rows.map(r => h("article.panel.hospital",
        h("div.row.between", h("div.person", h("span.hosp-ic", icon("hospital")), h("div", h("h2", r.name), metaLine(r.distance && icon("map-pin"), r.distance))),
          isAdmin() && menu([{ icon: "pencil", label: t("Edit", "এডিট"), run: () => editHospital(r, draw) }, { icon: "trash-2", danger: true, label: t("Delete", "মুছুন"), run: () => removeRow("referral_hospitals", r.id, r.name, draw) }])),
        r.address && h("p", r.address), chips(r.specialties), r.note && h("p.muted.pre", r.note),
        h("div.row", r.phone && callLink(t("Call", "কল"), r.phone.split(/[,/]/)[0]), r.map_link && h("a.btn.small", { href: r.map_link, target: "_blank", rel: "noopener noreferrer" }, icon("navigation"), h("span", t("Directions", "পথ"))), r.phone && h("span.muted", r.phone))))) :
        empty("hospital", t("No hospitals listed", "কোনো হাসপাতাল নেই"), isAdmin() ? t("Add nearby hospitals students can be referred to.", "কাছের যেসব হাসপাতালে রেফার করা যায়, সেগুলো যোগ করুন।") : t("The medical center hasn't added referral hospitals yet.", "মেডিকেল সেন্টার এখনও রেফারেল হাসপাতাল যোগ করেনি।"))];
  });
  add(box, list); draw();
}
function editHospital(r, after) {
  const dlg = openDialog(r ? t("Edit hospital", "হাসপাতাল এডিট") : t("Add hospital", "হাসপাতাল যোগ করুন"), form([
    { name: "name", label: t("Name", "নাম"), required: true, min: 2, max: 120, value: r?.name },
    { name: "address", label: t("Address", "ঠিকানা"), max: 200, value: r?.address },
    { name: "phone", label: t("Phone", "ফোন"), max: 60, value: r?.phone, half: true, help: t("Separate several with commas", "একাধিক হলে কমা দিন") },
    { name: "distance", label: t("Distance or area", "দূরত্ব বা এলাকা"), max: 40, value: r?.distance, half: true, placeholder: t("5 km, Savar", "৫ কিমি, সাভার") },
    { name: "specialties", label: t("Specialties", "বিশেষত্ব"), value: r?.specialties?.join(", "), transform: toList, help: t("Separate with commas", "কমা দিয়ে আলাদা করুন") },
    { name: "map_link", label: t("Map link", "ম্যাপ লিংক"), max: 390, value: r?.map_link, transform: toLink, placeholder: "https://maps.google.com/..." },
    { name: "note", label: t("Note", "নোট"), type: "textarea", rows: 2, max: 300, value: r?.note }
  ], t("Save", "সেভ করুন"), async v => { await q(r ? db.from("referral_hospitals").update(v).eq("id", r.id) : db.from("referral_hospitals").insert(v)); dlg.close(); toast(t("Saved", "সেভ হয়েছে")); after(); }));
}

/* ---------- Blood bank ---------- */
function bloodTab(box) {
  let s = "", group = "", onlyAvail = false; const list = h("div"), bar = h("div.filters"), top = h("div");
  const draw = () => fill(list, pagedList((a, b) => {
    let c = db.from("blood_donors").select("*,donor:directory!user_id(id,full_name,department,avatar_path,role)").order("available", { ascending: false }).order("times_donated", { ascending: false }).range(a, b);
    if (group) c = c.eq("blood_group", group);
    if (onlyAvail) c = c.eq("available", true);
    if (term(s)) c = c.ilike("area", like(s));
    return q(c).then(rows => rows.filter(r => r.donor));
  }, donorRow, empty("droplet", t("No donors listed yet", "এখনও কোনো রক্তদাতা নেই"), t("Add yourself so classmates can reach you when blood is needed.", "নিজেকে যোগ করুন, রক্ত লাগলে সহপাঠীরা আপনাকে পাবে।"), button(t("I'm a donor", "আমি রক্তদাতা"), { icon: "plus", onclick: () => donorDialog(reloadMedical) })), "list"));
  const drawBar = () => fill(bar, searchBox(t("Area, e.g. Savar", "এলাকা, যেমন সাভার"), v => { s = v; draw(); }, s),
    pick(t("Any group", "সব গ্রুপ"), BLOOD_GROUPS, v => { group = v; draw(); }, group),
    h("label.check", h("input", { type: "checkbox", checked: onlyAvail, onchange: e => { onlyAvail = e.target.checked; draw(); } }), h("span", t("Available only", "শুধু যারা আছেন"))));
  load(top, async () => {
    const mine = await q(db.from("blood_donors").select("*").eq("user_id", uid()).maybeSingle());
    const stars = (await q(db.from("blood_donors").select("blood_group,times_donated,donor:directory!user_id(full_name)").gt("times_donated", 0).order("times_donated", { ascending: false }).limit(5))).filter(r => r.donor);
    return [h("div.row.between.mb",
      h("p.hint", icon("info"), t("Your phone number is shown to members so they can reach you for donation.", "আপনার ফোন নম্বর সদস্যদের দেখানো হবে, যাতে রক্তের দরকারে তারা যোগাযোগ করতে পারে।")),
      mine ? button(t("Edit my donor info", "আমার তথ্য এডিট"), { kind: "small", icon: "pencil", onclick: () => donorDialog(reloadMedical, mine) }) : button(t("I'm a donor", "আমি রক্তদাতা"), { kind: "primary", icon: "plus", onclick: () => donorDialog(reloadMedical) })),
      stars.length > 0 && h("div.panel.top-donors", h("h3", icon("award"), t("Top donors", "শীর্ষ রক্তদাতা")), h("div.donor-stars", stars.map(r => h("div.star-donor", h("span.bg-badge", r.blood_group), h("strong", r.donor.full_name), h("small", t(`${r.times_donated}× donated`, `${num(r.times_donated)} বার`))))))];
  });
  fill(box, top, bar, list); drawBar(); draw();
}
function donorRow(d) {
  const own = d.user_id === uid();
  return h("div.list-row", h("span.bg-badge", d.blood_group),
    h("div.grow", personLink(d.donor), metaLine(d.area, d.last_donated && t("Last donated ", "শেষ দান ") + fmtDate(d.last_donated), d.times_donated > 0 && t(`${d.times_donated}× donated`, `${num(d.times_donated)} বার দান`)), d.note && h("p.one-line", d.note)),
    d.available ? h("span.tag.ok", icon("circle-check"), t("Available", "আছেন")) : h("span.tag.warn", t("Not now", "এখন নয়")),
    callLink(d.phone, d.phone, "small"),
    own && iconButton(t("Remove me", "সরান"), "trash-2", { onclick: () => confirmDialog(t("Remove your donor listing?", "আপনার রক্তদাতা তথ্য সরাবেন?"), t("People won't see you in the blood bank.", "ব্লাড ব্যাংকে আপনাকে আর দেখা যাবে না।"), t("Remove", "সরান")).then(ok => ok && attempt(() => q(db.from("blood_donors").delete().eq("user_id", uid())), t("Removed", "সরানো হয়েছে")).then(reloadMedical)) }));
}
function donorDialog(after, mine) {
  const dlg = openDialog(mine ? t("My donor info", "আমার রক্তদাতা তথ্য") : t("Become a blood donor", "রক্তদাতা হন"), form([
    { name: "blood_group", label: t("Blood group", "রক্তের গ্রুপ"), type: "select", half: true, options: BLOOD_GROUPS, value: mine?.blood_group },
    { name: "phone", label: t("Phone", "ফোন"), type: "tel", required: true, max: 24, half: true, value: mine?.phone },
    { name: "area", label: t("Area", "এলাকা"), max: 80, value: mine?.area, placeholder: t("Ashulia, Savar", "আশুলিয়া, সাভার") },
    { name: "last_donated", label: t("Last donated", "শেষ দান করেছেন"), type: "date", half: true, value: mine?.last_donated, max: today() },
    { name: "times_donated", label: t("Times donated", "কতবার দান করেছেন"), type: "number", inputmode: "numeric", half: true, value: mine?.times_donated, transform: v => (v ? Math.min(500, Math.max(0, parseInt(v, 10))) : 0) },
    { name: "available", label: t("Available to donate now", "এখন দান করতে পারবেন"), type: "checkbox", value: mine ? mine.available : true },
    { name: "note", label: t("Note", "নোট"), max: 200, value: mine?.note, help: t("Anything donors should know", "যা জানানো দরকার") }
  ], t("Save", "সেভ করুন"), async v => {
    v.updated_at = new Date().toISOString();
    await q(db.from("blood_donors").upsert({ ...v, user_id: uid() }));
    dlg.close(); toast(t("Saved", "সেভ হয়েছে")); after();
  }));
}

/* ---------- Mental health ---------- */
function wellbeingTab(box) {
  const list = h("div");
  const draw = () => load(list, async () => {
    const counselors = await q(db.from("counselors").select("*").order("sort").order("name"));
    const mine = await q(db.from("counselor_requests").select("*,counselor:counselors(name,name_bn)").eq("user_id", uid()).order("created_at", { ascending: false }).limit(20));
    const adminReqs = isAdmin() ? await q(db.from("counselor_requests").select("*,student:directory!user_id(full_name,department),counselor:counselors(name)").order("created_at", { ascending: false }).limit(50)) : [];
    return [
      h("div.notice", icon("heart-handshake"), h("p", t("Talking to someone helps. Sessions are confidential. In a crisis, use the Emergency numbers or reach a trusted person right away.", "কারও সাথে কথা বললে ভালো লাগে। আলোচনা গোপন থাকে। সংকটে জরুরি নম্বরে বা বিশ্বস্ত কারও কাছে এখনই পৌঁছান।"))),
      isAdmin() && h("div.row.end.mb", button(t("Add counselor", "কাউন্সেলর যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => editCounselor(null, draw) })),
      counselors.length ? h("div.stack", counselors.map(c => counselorCard(c, draw))) : empty("brain", t("No counselor added yet", "এখনও কোনো কাউন্সেলর যোগ হয়নি"), isAdmin() ? t("Add the campus counselor or psychiatrist and keep their availability updated.", "ক্যাম্পাসের কাউন্সেলর বা সাইকিয়াট্রিস্ট যোগ করুন ও তাঁর অবস্থা হালনাগাদ রাখুন।") : t("The medical center hasn't added a counselor yet. Use the Emergency numbers if you need help now.", "মেডিকেল সেন্টার এখনও কাউন্সেলর যোগ করেনি। এখনই দরকার হলে জরুরি নম্বর ব্যবহার করুন।")),
      mine.length > 0 && [h("h2.mt", t("My session requests", "আমার সেশন অনুরোধ")), h("div.list", mine.map(r => h("div.list-row", icon("calendar-check"), h("div.grow", h("strong", (LANG === "bn" && r.counselor?.name_bn) || r.counselor?.name || t("Counselor", "কাউন্সেলর")), metaLine(ago(r.created_at), r.preferred_time), r.reply && h("p.one-line", t("Reply: ", "উত্তর: ") + r.reply)), h("span.tag", { class: r.status === "scheduled" ? "ok" : "" }, reqStatus[r.status]()), r.status === "pending" && iconButton(t("Withdraw", "তুলে নিন"), "x", { onclick: () => attempt(() => q(db.from("counselor_requests").delete().eq("id", r.id))).then(draw) }))))],
      isAdmin() && adminReqs.length > 0 && [h("h2.mt", t("Session requests", "সেশন অনুরোধ")), h("div.list", adminReqs.map(r => adminReqRow(r, draw)))]
    ];
  });
  add(box, list); draw();
}
function counselorCard(c, after) {
  const av = AVAIL[c.availability];
  const setAv = v => attempt(() => q(db.from("counselors").update({ availability: v }).eq("id", c.id))).then(after);
  const sel = isAdmin() && (() => { const s = h("select.slim", { "aria-label": t("Availability", "অবস্থা"), onchange: e => setAv(e.target.value) }, Object.entries(AVAIL).map(([k, v]) => h("option", { value: k }, v[1]()))); s.value = c.availability; return s; })();
  return h("article.panel.counselor",
    h("div.row.between", h("div.person", h("span.couns-ic", icon("brain")), h("div", h("h2", (LANG === "bn" && c.name_bn) || c.name), c.title && h("p.spec", c.title), metaLine(c.room && t("Room ", "রুম ") + c.room, c.schedule_note))),
      h("div.row", h("span.tag", { class: av[0] }, av[1]()), isAdmin() && [sel, iconButton(t("Edit", "এডিট"), "pencil", { onclick: () => editCounselor(c, after) }), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("counselors", c.id, c.name, after) })])),
    c.about && h("p.pre", c.about),
    h("div.row", c.is_active && button(t("Request a confidential session", "গোপন সেশনের অনুরোধ"), { kind: "primary", icon: "calendar-plus", onclick: () => requestSession(c, after) }), c.phone && callLink(t("Call", "কল"), c.phone, "small")));
}
function requestSession(c, after) {
  const dlg = openDialog(t("Request a session", "সেশনের অনুরোধ") + " — " + ((LANG === "bn" && c.name_bn) || c.name), [
    h("p.hint", icon("lock"), t("Only you and the medical center can read this.", "এটা শুধু আপনি ও মেডিকেল সেন্টার পড়তে পারবে।")),
    form([
      { name: "preferred_time", label: t("When suits you?", "কখন সময় দিতে পারবেন?"), max: 120, placeholder: t("Sunday afternoon", "রবিবার বিকেল") },
      { name: "note", label: t("What would you like to talk about?", "কী নিয়ে কথা বলতে চান?"), type: "textarea", rows: 3, max: 1000, help: t("Optional. Share only what you want to.", "ঐচ্ছিক। যতটা চান ততটুকুই লিখুন।") }
    ], t("Send request", "অনুরোধ পাঠান"), async v => { await q(db.from("counselor_requests").insert({ counselor_id: c.id, ...v })); dlg.close(); toast(t("Request sent. The counselor will reach you.", "অনুরোধ গেছে। কাউন্সেলর যোগাযোগ করবেন।")); after(); })
  ]);
}
function adminReqRow(r, after) {
  const answer = status => { const d = openDialog(status === "scheduled" ? t("Schedule session", "সময় দিন") : t("Update request", "আপডেট"), form([{ name: "reply", label: t("Reply to the student", "শিক্ষার্থীকে উত্তর"), type: "textarea", rows: 2, max: 1000, value: r.reply }], t("Save", "সেভ"), async v => { await q(db.from("counselor_requests").update({ status, reply: v.reply }).eq("id", r.id)); d.close(); after(); }), "narrow"); };
  return h("div.list-row", icon("brain"),
    h("div.grow", h("strong", r.student?.full_name || t("Member", "সদস্য")), metaLine(r.student?.department, r.counselor?.name, ago(r.created_at), r.preferred_time), r.note && h("p.one-line", r.note)),
    h("span.tag", { class: r.status === "scheduled" ? "ok" : "" }, reqStatus[r.status]()),
    r.status === "pending" && [button(t("Schedule", "সময় দিন"), { kind: "small primary", onclick: () => answer("scheduled") }), iconButton(t("Mark done", "শেষ"), "circle-check", { onclick: () => attempt(() => q(db.from("counselor_requests").update({ status: "done" }).eq("id", r.id))).then(after) })]);
}
function editCounselor(c, after) {
  const dlg = openDialog(c ? t("Edit counselor", "কাউন্সেলর এডিট") : t("Add counselor", "কাউন্সেলর যোগ করুন"), form([
    { name: "name", label: t("Name in English", "ইংরেজি নাম"), required: true, min: 2, max: 100, value: c?.name, half: true },
    { name: "name_bn", label: t("Name in Bangla", "বাংলা নাম"), max: 100, value: c?.name_bn, half: true },
    { name: "title", label: t("Title", "পদবি"), max: 100, value: c?.title, placeholder: t("Psychiatrist, Counselor", "সাইকিয়াট্রিস্ট, কাউন্সেলর") },
    { name: "availability", label: t("Availability", "অবস্থা"), type: "select", half: true, options: Object.entries(AVAIL).map(([k, v]) => [k, v[1]()]), value: c?.availability },
    { name: "room", label: t("Room", "রুম"), max: 30, half: true, value: c?.room },
    { name: "phone", label: t("Phone", "ফোন"), type: "tel", max: 24, value: c?.phone, half: true },
    { name: "schedule_note", label: t("When they sit", "কখন বসেন"), max: 200, value: c?.schedule_note, half: true, placeholder: t("Sun–Thu, 11am–2pm", "রবি–বৃহ, ১১টা–২টা") },
    { name: "about", label: t("About", "পরিচিতি"), type: "textarea", rows: 2, max: 600, value: c?.about }
  ], t("Save", "সেভ করুন"), async v => { await q(c ? db.from("counselors").update(v).eq("id", c.id) : db.from("counselors").insert(v)); dlg.close(); toast(t("Saved", "সেভ হয়েছে")); after(); }));
}
