/* Question bank, notes, research, saved items. */
"use strict";

/* ---------- Approval state ---------- */
const STATE = { pending: ["clock", "warn", () => t("Waiting for approval", "অনুমোদনের অপেক্ষায়")], approved: ["circle-check", "ok", () => t("Approved", "অনুমোদিত")], rejected: ["circle-x", "bad", () => t("Not approved", "অনুমোদন হয়নি")] };
const stateTag = r => h("span.tag", { class: STATE[r.status][1] }, icon(STATE[r.status][0]), STATE[r.status][2]());
/** Tells the owner (or an admin) where an upload stands. Approved items show nothing. */
const stateNotice = r => r.status !== "approved" && h("div.notice", { class: STATE[r.status][1] }, icon(STATE[r.status][0]), h("div", h("strong", STATE[r.status][2]()),
  h("p", r.status === "pending" ? t("Only you and the admins can see this until an admin approves it.", "অ্যাডমিন অনুমোদন না দেওয়া পর্যন্ত এটা শুধু আপনি ও অ্যাডমিনরা দেখতে পাবেন।") : t("Reason: ", "কারণ: ") + r.review_note)));
const sentToast = text => toast(isAdmin() ? text : t("Sent to the admins for approval", "অনুমোদনের জন্য অ্যাডমিনের কাছে পাঠানো হয়েছে"));
const approvalHint = () => !isAdmin() && h("p.hint", icon("shield"), t("An admin checks every upload before others can see it.", "অন্যরা দেখার আগে প্রতিটি আপলোড একজন অ্যাডমিন যাচাই করেন।"));
/** Approve and reject buttons for admins. type: question | note | paper */
function reviewButtons(type, r, after) {
  if (!isAdmin()) return null;
  const send = (status, note) => q(db.rpc("review_submission", { p_type: type, p_id: r.id, p_status: status, p_note: note ?? null })).then(() => { refreshBadges().catch(console.warn); after(); });
  const reject = () => { const d = openDialog(t("Reject this upload", "আপলোডটি বাতিল করুন"), form([{ name: "note", label: t("Reason", "কারণ"), type: "textarea", required: true, max: 500, rows: 3, help: t("The person who uploaded it will see this.", "যিনি আপলোড করেছেন তিনি এটা দেখতে পাবেন।") }], t("Reject", "বাতিল করুন"), async v => { await send("rejected", v.note); d.close(); toast(t("Rejected", "বাতিল হয়েছে")); }), "narrow"); };
  return h("div.row", r.status !== "rejected" && button(t("Reject", "বাতিল করুন"), { kind: "danger small", icon: "x", onclick: reject }),
    r.status !== "approved" && button(t("Approve", "অনুমোদন দিন"), { kind: "primary small", icon: "check", onclick: () => attempt(() => send("approved"), t("Approved", "অনুমোদিত")) }));
}

/* ---------- Questions ---------- */
const EXAMS = () => [["Quiz", t("Quiz", "কুইজ")], ["Midterm", t("Midterm", "মিডটার্ম")], ["Final", t("Final", "ফাইনাল")], ["Lab", t("Lab", "ল্যাব")], ["Other", t("Other", "অন্যান্য")]];
const examName = k => EXAMS().find(e => e[0] === k)?.[1] || k;
const QUESTION = `*,similar_count,uploader:directory!uploader_id(${PERSON})`;
/** One numbered row, laid out like a printed question paper. */
function questionRow(r, i) {
  return h("li", h("span.qn", num(i + 1) + "."),
    h("div", h("a.exam", { href: "#/question/" + r.id }, r.similar_count > 0 ? h("mark", r.body) : r.body),
      h("div.meta", h("strong", r.course), h("span", examName(r.exam_type)), h("span", r.semester), r.teacher && h("span", r.teacher), r.file_path && h("span", icon("paperclip"), t("Paper attached", "প্রশ্নপত্র আছে")),
 r.similar_count > 0 && h("span.repeat", t(`${r.similar_count} similar in other papers`, `মিল আছে আরও ${num(r.similar_count)}টি প্রশ্নে`)))),
    h("span.marks", r.marks ? `[${num(r.marks)}]` : ""), saveButton("question", r.id));
}
pages.questions = root => {
  const f = { s: "", course: "", semester: "", exam: "", topic: "" }; let facets = [];
  const list = h("div"), bar = h("div.filters");
  const draw = () => fill(list, pagedList((a, b) => {
    let c = db.from("questions").select(QUESTION).eq("status", "approved").order("created_at", { ascending: false }).range(a, b);
    if (term(f.s)) c = c.or(`body.ilike."${like(f.s)}",course.ilike."${like(f.s)}",teacher.ilike."${like(f.s)}"`);
    if (f.course) c = c.eq("course", f.course); if (f.semester) c = c.eq("semester", f.semester); if (f.exam) c = c.eq("exam_type", f.exam); if (f.topic) c = c.contains("topics", [f.topic]);
    return q(c);
  }, questionRow, empty("file-question-mark", t("No questions here yet", "এখানে এখনও কোনো প্রশ্ন নেই"), t("Add one from a paper you have.", "আপনার কাছে থাকা প্রশ্নপত্র থেকে একটা যোগ করুন।"), button(t("Add question", "প্রশ্ন যোগ করুন"), { icon: "plus", onclick: () => questionDialog(facets) })), "paper"));
  const drawBar = () => {
    const src = f.course ? facets.filter(x => x.course === f.course) : facets, uniq = k => [...new Set(src.flatMap(x => x[k]))];
    const set = k => v => { f[k] = v; if (k === "course") { f.topic = ""; f.semester = ""; drawBar(); } draw(); };
    fill(bar, searchBox(t("Search question text, course or teacher", "প্রশ্ন, কোর্স বা শিক্ষকের নাম দিয়ে খুঁজুন"), set("s"), f.s), pick(t("All courses", "সব কোর্স"), facets.map(x => x.course), set("course"), f.course), pick(t("All exams", "সব পরীক্ষা"), EXAMS(), set("exam"), f.exam), pick(t("All semesters", "সব সেমিস্টার"), uniq("semesters"), set("semester"), f.semester), pick(t("All topics", "সব টপিক"), uniq("topics").sort(), set("topic"), f.topic));
  };
  add(root, [pageHead(t("Question bank", "প্রশ্ন ব্যাংক"), button(t("Topic trends", "টপিক ট্রেন্ড"), { icon: "chart-column", kind: "quiet", onclick: () => go("/trends") }), button(t("Add question", "প্রশ্ন যোগ করুন"), { kind: "primary", icon: "plus", onclick: () => questionDialog(facets) })), bar, list]);
  drawBar(); draw(); q(db.rpc("question_facets")).then(d => { facets = d; drawBar(); }).catch(console.error);
};
function questionDialog(facets = []) {
  const similar = h("div.similar", { hidden: true, "aria-live": "polite" });
  const check = debounce(async inputs => {
    const course = courseCode(inputs.course.value), body = inputs.body.value.trim();
    if (course.length < 3 || body.length < 15) { similar.hidden = true; return; }
    const rows = await q(db.rpc("similar_questions", { p_course: course, p_body: body })).catch(() => []);
    similar.hidden = !rows.length;
    fill(similar, h("strong", t("Already in the bank?", "এটা কি আগে থেকেই আছে?")), rows.slice(0, 3).map(r => h("p", h("mark", r.body.slice(0, 160)), " ", h("small", `${r.semester}, ${examName(r.exam_type)}`))));
  }, 500);
  const d = openDialog(t("Add question", "প্রশ্ন যোগ করুন"), form([
    { name: "course", label: t("Course code", "কোর্স কোড"), required: true, min: 3, max: 20, half: true, list: facets.map(x => x.course), transform: courseCode, placeholder: "CSE221", oninput: (_, i) => check(i) },
    { name: "exam_type", label: t("Exam", "পরীক্ষা"), type: "select", half: true, options: EXAMS() },
    { name: "semester", label: t("Semester", "সেমিস্টার"), type: "select", half: true, options: semesters() },
    { name: "marks", label: t("Marks", "নম্বর"), type: "number", half: true, inputmode: "numeric", transform: v => (v ? Math.min(100, Math.max(1, parseInt(v, 10))) : null) },
    { name: "teacher", label: t("Teacher or section", "শিক্ষক বা সেকশন"), max: 100 },
    { name: "body", label: t("Question", "প্রশ্ন"), type: "textarea", required: true, max: 4000, rows: 5, oninput: (_, i) => check(i) }, similar,
    { name: "topics", label: t("Topics", "টপিক"), help: t("Separate with commas, e.g. Graph, Dijkstra", "কমা দিয়ে আলাদা করুন, যেমন Graph, Dijkstra"), transform: toList, list: facets.flatMap(x => x.topics) },
    approvalHint(), { name: "file", label: t("Photo or PDF of the paper", "প্রশ্নপত্রের ছবি বা PDF"), type: "file", rule: DOCUMENT, help: t("Up to 20 MB", "সর্বোচ্চ ২০ MB") }
  ], t("Add question", "প্রশ্ন যোগ করুন"), async ({ file, ...v }) => {
    if (file) v.file_path = await upload("uploads", "questions", file);
    const row = await q(db.from("questions").insert(v).select("id").single()); d.close(); sentToast(t("Question added", "প্রশ্ন যোগ হয়েছে")); go("/question/" + row.id);
  }));
}
pages.question = (root, id) => {
  const box = h("div"); add(root, [backLink("/questions", t("Question bank", "প্রশ্ন ব্যাংক")), box]);
  load(box, async () => {
    const r = await q(db.from("questions").select(QUESTION).eq("id", id).maybeSingle());
    if (!r) return empty("file-question-mark", t("Question not found", "প্রশ্নটি পাওয়া যায়নি"));
    const sim = await q(db.rpc("similar_questions", { p_course: r.course, p_body: r.body, p_exclude: id })), own = r.uploader_id === uid();
    return [stateNotice(r), h("article.sheet.single", h("header", h("strong", r.course), h("span", [examName(r.exam_type), r.semester].join(", ")), h("div", h("span", r.teacher || ""), h("span", r.marks ? t(`Marks: ${r.marks}`, `নম্বর: ${num(r.marks)}`) : ""))),
      h("p.exam.pre", r.body), chips(r.topics),
      h("footer", h("div.row", metaLine(t("Added by ", "যোগ করেছেন ") + personName(r.uploader), fmtDate(r.created_at))),
        h("div.row", r.file_path && button(t("Open paper", "প্রশ্নপত্র খুলুন"), { icon: "file-text", onclick: () => openFile(r.file_path) }), saveButton("question", id), reviewButtons("question", r, render),
          menu([{ icon: "link", label: t("Copy link", "লিংক কপি করুন"), run: () => copyText(location.href) }, !own && { icon: "flag", label: t("Report", "রিপোর্ট করুন"), run: () => reportDialog("question", id) }, (own || isAdmin()) && { icon: "trash-2", danger: true, label: t("Delete", "মুছে ফেলুন"), run: () => removeRow("questions", id, t("This question will be removed from the bank.", "প্রশ্নটি ব্যাংক থেকে মুছে যাবে।"), () => go("/questions")) }])))),
    h("h2", t("Similar questions in this course", "এই কোর্সের মিল আছে এমন প্রশ্ন")),
    sim.length ? h("div.list", sim.map(s => h("a.list-row", { href: "#/question/" + s.id }, h("div.grow", h("p.exam", s.body), metaLine(s.semester, examName(s.exam_type), t(`${Math.round(s.score * 100)}% alike`, `${num(Math.round(s.score * 100))}% মিল`)))))) : h("p.muted", t("None so far. More papers make this more useful.", "এখনও পাওয়া যায়নি। আরও প্রশ্নপত্র যোগ হলে এটা কাজে আসবে।"))];
  });
};
pages.trends = root => {
  const box = h("div"), bar = h("div.filters"); add(root, [backLink("/questions", t("Question bank", "প্রশ্ন ব্যাংক")), pageHead(t("Topic trends", "টপিক ট্রেন্ড")), h("p.lead", t("How often each topic appears in the papers added to the bank.", "ব্যাংকে যোগ হওয়া প্রশ্নপত্রে কোন টপিক কতবার এসেছে।")), bar, box]);
  const show = course => { fill(box); load(box, async () => {
    const rows = await q(db.rpc("topic_trends", { p_course: course })), sems = [...new Set(rows.map(r => r.semester))].sort((a, b) => semKey(a) - semKey(b)), sum = new Map();
    rows.forEach(r => sum.set(r.topic, (sum.get(r.topic) || 0) + Number(r.total)));
    if (!sum.size) return empty("chart-column", t("No topics yet", "এখনও কোনো টপিক নেই"), t("Add topics when you add questions.", "প্রশ্ন যোগ করার সময় টপিক লিখুন।"));
    const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 12), max = top[0][1];
    return [h("div.table-wrap", h("table.trend", h("thead", h("tr", h("th", t("Topic", "টপিক")), h("th", t("Times asked", "কতবার এসেছে")), sems.map(s => h("th.n", s)))), h("tbody", top.map(([topic, n]) => h("tr", h("th", topic), h("td", h("div.bar", { style: `--w:${n / max * 100}%` }, h("span", num(n)))), sems.map(s => h("td.n", num(Number(rows.find(r => r.topic === topic && r.semester === s)?.total || 0))))))))),
      sems.length < 3 && h("p.muted", t(`Based on only ${sems.length} semester(s), so don't rely on it yet.`, `মাত্র ${num(sems.length)}টি সেমিস্টারের তথ্য, তাই এখনই এর উপর নির্ভর করবেন না।`))];
  }); };
  load(bar, async () => { const f = await q(db.rpc("question_facets")); if (!f.length) { fill(box, empty("chart-column", t("Add questions first", "আগে প্রশ্ন যোগ করুন"))); return []; } const s = h("select", { "aria-label": t("Course", "কোর্স"), onchange: e => show(e.target.value) }, f.map(x => h("option", { value: x.course }, x.course))); show(f[0].course); return s; });
};
const semKey = s => { const [term_, y] = s.split(" "); return Number(y) * 10 + ["Spring", "Summer", "Fall"].indexOf(term_); };

/* ---------- Notes ---------- */
const NOTE = `*,rating_avg,rating_count,uploader:directory!uploader_id(${PERSON})`;
const fileKind = n => ({ pdf: "PDF", ppt: "PowerPoint", pptx: "PowerPoint" })[n.split(".").pop().toLowerCase()] || t("Image", "ছবি");
const noteRow = r => h("div.list-row", icon(fileKind(r.file_name) === "PDF" ? "file-text" : fileKind(r.file_name) === "PowerPoint" ? "presentation" : "image"),
  h("a.grow", { href: "#/note/" + r.id }, h("strong", r.title), h("div.meta", h("strong", r.course), r.chapter && h("span", r.chapter), h("span", r.semester), h("span", `${fileKind(r.file_name)}, ${fileSize(r.file_size)}`))), r.rating_count > 0 && h("span.rating", icon("star"), num(r.rating_avg)), saveButton("note", r.id));
pages.notes = root => {
  const f = { s: "", course: "", sort: "new" }; let courses = []; const list = h("div"), bar = h("div.filters");
  const draw = () => { const make = c => { if (term(f.s)) c = c.or(`title.ilike."${like(f.s)}",course.ilike."${like(f.s)}",chapter.ilike."${like(f.s)}"`); if (f.course) c = c.eq("course", f.course); return c; };
    const none = empty("notebook-text", t("No notes here yet", "এখানে এখনও কোনো নোট নেই"), t("Upload yours to help the next batch.", "আপনার নোট আপলোড করুন, পরের ব্যাচের কাজে লাগবে।"));
    if (f.sort === "new") return fill(list, pagedList((a, b) => q(make(db.from("notes").select(NOTE).eq("status", "approved")).order("created_at", { ascending: false }).range(a, b)), noteRow, none, "list"));
    const box = h("div"); fill(list, box); load(box, async () => { const rows = (await q(make(db.from("notes").select(NOTE).eq("status", "approved")).order("created_at", { ascending: false }).limit(300))).filter(r => r.rating_count > 0).sort((a, b) => b.rating_avg - a.rating_avg || b.rating_count - a.rating_count); return rows.length ? h("div.list", rows.map(noteRow)) : empty("star", t("No rated notes yet", "এখনও কোনো নোটে রেটিং নেই")); }); };
  const drawBar = () => { const sort = h("select", { "aria-label": t("Sort", "সাজান"), onchange: e => { f.sort = e.target.value; draw(); } }, h("option", { value: "new" }, t("Newest", "নতুন আগে")), h("option", { value: "top" }, t("Highest rated", "সেরা রেটিং"))); sort.value = f.sort; fill(bar, searchBox(t("Search title, course or chapter", "শিরোনাম, কোর্স বা অধ্যায় দিয়ে খুঁজুন"), v => { f.s = v; draw(); }, f.s), pick(t("All courses", "সব কোর্স"), courses, v => { f.course = v; draw(); }, f.course), sort); };
  add(root, [pageHead(t("Notes", "নোট"), button(t("Upload note", "নোট আপলোড করুন"), { kind: "primary", icon: "upload", onclick: () => noteDialog(courses) })), bar, list]); drawBar(); draw();
  q(db.from("notes").select("course").eq("status", "approved").limit(1000)).then(d => { courses = [...new Set(d.map(x => x.course))].sort(); drawBar(); }).catch(console.error);
};
function noteDialog(courses) {
  const d = openDialog(t("Upload note", "নোট আপলোড করুন"), form([
    approvalHint(), { name: "file", label: t("File", "ফাইল"), type: "file", rule: DOCUMENT, required: true, help: t("PDF, PowerPoint or image, up to 20 MB", "PDF, PowerPoint বা ছবি, সর্বোচ্চ ২০ MB") },
    { name: "title", label: t("Title", "শিরোনাম"), required: true, min: 3, max: 160 },
    { name: "course", label: t("Course code", "কোর্স কোড"), required: true, min: 3, max: 20, half: true, list: courses, transform: courseCode, placeholder: "CSE221" }, { name: "semester", label: t("Semester", "সেমিস্টার"), type: "select", half: true, options: semesters() },
    { name: "chapter", label: t("Chapter or topic", "অধ্যায় বা টপিক"), max: 100 }, { name: "description", label: t("Description", "বর্ণনা"), type: "textarea", rows: 3, max: 1000 }
  ], t("Upload", "আপলোড করুন"), async ({ file, ...v }) => { v.file_path = await upload("uploads", "notes", file); const r = await q(db.from("notes").insert({ ...v, file_name: file.name.slice(-200), file_size: file.size }).select("id").single()); d.close(); sentToast(t("Note uploaded", "নোট আপলোড হয়েছে")); go("/note/" + r.id); }));
}
pages.note = (root, id) => {
  const box = h("div"); add(root, [backLink("/notes", t("Notes", "নোট")), box]);
  load(box, async () => {
    const [r, mine] = await Promise.all([q(db.from("notes").select(NOTE).eq("id", id).maybeSingle()), q(db.from("note_ratings").select("rating").eq("note_id", id).eq("user_id", uid()).maybeSingle())]);
    if (!r) return empty("notebook-text", t("Note not found", "নোটটি পাওয়া যায়নি"));
    const own = r.uploader_id === uid(), thread = h("div.thread"); load(thread, () => commentThread("note_comments", "note_id", id));
    const stars = h("div.stars", { role: "group", "aria-label": t("Your rating", "আপনার রেটিং") }, [1, 2, 3, 4, 5].map(n => h("button", { type: "button", class: n <= (mine?.rating || 0) ? "on" : "", "aria-label": t(`${n} of 5`, `৫-এ ${num(n)}`), onclick: () => attempt(() => q(db.from("note_ratings").upsert({ note_id: id, user_id: uid(), rating: n })), t("Rating saved", "রেটিং সেভ হয়েছে")).then(render) }, icon("star"))));
    return [stateNotice(r), h("article.panel", h("div.row.between.top", h("div", h("h1", r.title), h("div.meta", h("strong", r.course), r.chapter && h("span", r.chapter), h("span", r.semester))), menu([{ icon: "link", label: t("Copy link", "লিংক কপি করুন"), run: () => copyText(location.href) }, !own && { icon: "flag", label: t("Report", "রিপোর্ট করুন"), run: () => reportDialog("note", id) }, (own || isAdmin()) && { icon: "trash-2", danger: true, label: t("Delete", "মুছে ফেলুন"), run: () => removeRow("notes", id, r.title, () => go("/notes")) }])),
      r.description && h("p.pre", linkify(r.description)), personRow(r.uploader, fmtDate(r.created_at)),
      h("div.row.between", h("div.row", button(t("Open file", "ফাইল খুলুন"), { kind: "primary", icon: "file-text", onclick: () => openFile(r.file_path) }), saveButton("note", id), h("span.muted", `${fileKind(r.file_name)}, ${fileSize(r.file_size)}`)),
        reviewButtons("note", r, render), r.status === "approved" && h("div", !own && stars, h("small.muted", r.rating_count ? t(`${r.rating_avg} from ${r.rating_count} rating(s)`, `গড় ${num(r.rating_avg)}, ${num(r.rating_count)} জন রেটিং দিয়েছেন`) : t("No ratings yet", "এখনও রেটিং নেই"))))),
    r.status === "approved" && h("section.panel", h("h2", t("Comments", "মন্তব্য")), thread)];
  });
};

/* ---------- Research ---------- */
const DOMAINS = ["Natural Language Processing", "Computer Vision", "Machine Learning", "Internet of Things", "Cyber Security", "Software Testing", "Power Systems", "Robotics", "Structural Engineering", "Technical Textiles", "Drug Delivery", "FinTech", "Applied Linguistics", "Cyber Law"];
pages.research = root => {
  const f = { s: "", domain: "" }; let domains = []; const list = h("div"), bar = h("div.filters"), match = h("section.panel");
  const draw = () => fill(list, pagedList((a, b) => { let c = db.from("papers").select(`*,owner:directory!owner_id(${PERSON})`).order("created_at", { ascending: false }).range(a, b); if (term(f.s)) c = c.or(`title.ilike."${like(f.s)}",authors.ilike."${like(f.s)}",domain.ilike."${like(f.s)}"`); if (f.domain) c = c.eq("domain", f.domain); return q(c.or(`status.eq.approved,owner_id.eq.${uid()}`)); },
    r => { const own = r.owner_id === uid(); return h("div.list-row", h("div.grow", r.link ? h("a", { href: r.link, target: "_blank", rel: "noopener noreferrer" }, h("strong", r.title)) : h("strong", r.title), r.authors && h("p", r.authors), metaLine(r.domain, r.department, t("Shared by ", "শেয়ার করেছেন ") + personName(r.owner))), r.privacy === "campus" && r.status !== "approved" && stateTag(r), r.privacy === "private" && h("span.tag", icon("lock"), t("Only me", "শুধু আমি")), (own || isAdmin()) && iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("papers", r.id, r.title, draw) })); },
    empty("microscope", t("No papers here yet", "এখানে এখনও কোনো পেপার নেই"), t("Share one you wrote or are reading.", "আপনার লেখা বা পড়া একটা পেপার শেয়ার করুন।")), "list"));
  const drawBar = () => fill(bar, searchBox(t("Search title, author or field", "শিরোনাম, লেখক বা বিষয় দিয়ে খুঁজুন"), v => { f.s = v; draw(); }, f.s), pick(t("All fields", "সব বিষয়"), domains, v => { f.domain = v; draw(); }, f.domain));
  const addPaper = () => { const d = openDialog(t("Add paper", "পেপার যোগ করুন"), form([
    { name: "title", label: t("Title", "শিরোনাম"), required: true, min: 5, max: 300 }, { name: "authors", label: t("Authors", "লেখক"), max: 400 }, { name: "domain", label: t("Research field", "গবেষণার বিষয়"), required: true, min: 2, max: 80, list: [...new Set([...domains, ...DOMAINS])], half: true }, { name: "department", label: t("Department", "ডিপার্টমেন্ট"), max: 60, list: DEPARTMENTS, value: me.profile.department, half: true },
    { name: "link", label: t("DOI or link", "DOI বা লিংক"), max: 380, placeholder: "https://doi.org/...", transform: v => toLink(v.replace(/^doi:\s*/i, "https://doi.org/").replace(/^(10\.\d+\/)/, "https://doi.org/$1")) }, { name: "privacy", label: t("Who can see it", "কে দেখতে পারবে"), type: "select", options: [["campus", t("All of campus", "পুরো ক্যাম্পাস")], ["private", t("Only me", "শুধু আমি")]] }
  ], t("Add paper", "পেপার যোগ করুন"), async v => { await q(db.from("papers").insert(v)); d.close(); v.privacy === "campus" ? sentToast(t("Paper added", "পেপার যোগ হয়েছে")) : toast(t("Paper added", "পেপার যোগ হয়েছে")); render(); })); };
  add(root, h("div.with-rail", h("div", pageHead(t("Research", "গবেষণা"), button(t("Add paper", "পেপার যোগ করুন"), { kind: "primary", icon: "plus", onclick: addPaper })), bar, list), h("aside.rail", match))); drawBar(); draw();
  q(db.from("papers").select("domain").eq("status", "approved").limit(1000)).then(d => { domains = [...new Set(d.map(x => x.domain))].sort(); drawBar(); }).catch(console.error);
  load(match, async () => {
    const title = h("h2", t("Shared research interests", "একই বিষয়ে আগ্রহী")), mine = [...me.profile.interests, ...me.profile.skills].map(x => x.toLowerCase());
    if (!mine.length) return [title, h("p.muted", t("Add your interests to find people working on the same things.", "আপনার আগ্রহের বিষয় যোগ করলে একই বিষয়ে কাজ করা মানুষ খুঁজে পাবেন।")), button(t("Add interests", "আগ্রহ যোগ করুন"), { kind: "small", onclick: () => go("/settings") })];
    const rows = (await q(db.from("directory").select(PERSON + ",skills,interests").neq("id", uid()).limit(1000))).map(p => ({ p, common: [...new Set([...p.interests, ...p.skills])].filter(x => mine.includes(x.toLowerCase())) })).filter(x => x.common.length).sort((a, b) => b.common.length - a.common.length).slice(0, 6);
    return [title, rows.length ? rows.map(({ p, common }) => personRow(p, common.join(", "))) : h("p.muted", t("No match yet.", "এখনও কারও সাথে মেলেনি।"))];
  });
};

/* ---------- Saved ---------- */
pages.saved = root => {
  let mode = "question"; const box = h("div"), bar = h("div");
  const draw = () => { fill(bar, tabs([["question", t("Questions", "প্রশ্ন")], ["note", t("Notes", "নোট")], ["post", t("Posts", "পোস্ট")]], mode, k => { mode = k; draw(); })); fill(box);
    load(box, async () => { const sel = { question: `item:questions(${QUESTION})`, note: `item:notes(${NOTE})`, post: `item:posts(${POST})` }[mode]; const rows = (await q(db.from("bookmarks").select(sel).not(mode + "_id", "is", null).order("created_at", { ascending: false }).limit(200))).map(r => r.item).filter(Boolean);
      if (!rows.length) return empty("bookmark", t("Nothing saved yet", "এখনও কিছু সেভ করা নেই"), t("Use the bookmark button on any question, note or post.", "যেকোনো প্রশ্ন, নোট বা পোস্টের বুকমার্ক বাটনে চাপুন।"));
      return mode === "question" ? h("ol.paper", rows.map(questionRow)) : mode === "note" ? h("div.list", rows.map(noteRow)) : h("div.stack", rows.map(p => postCard(p))); }); };
  add(root, [pageHead(t("Saved", "সেভ করা")), bar, box]); draw();
};
