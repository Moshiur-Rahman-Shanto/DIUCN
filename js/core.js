/* Shared helpers: language, DOM building, Supabase access, dialogs, forms. */
"use strict";

const CONFIG = window.CAMPUSQ_CONFIG || {};
const store = {
  get(key, fallback) { try { return localStorage.getItem("campusq." + key) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem("campusq." + key, value); } catch { /* storage unavailable */ } }
};

let LANG = store.get("lang", "bn");
/** Returns the text for the current language. */
const t = (en, bn) => (LANG === "bn" ? bn : en);
const locale = () => (LANG === "bn" ? "bn-BD" : "en-GB");
const num = n => new Intl.NumberFormat(locale(), { useGrouping: false }).format(n);
const fmtDate = (d, o = { day: "numeric", month: "short", year: "numeric" }) => new Intl.DateTimeFormat(locale(), o).format(new Date(d));
const dayPart = H => (H < 4 ? "রাত" : H < 6 ? "ভোর" : H < 12 ? "সকাল" : H < 15 ? "দুপুর" : H < 18 ? "বিকাল" : H < 20 ? "সন্ধ্যা" : "রাত");
function fmtTime(value) {
  const d = new Date(value);
  if (LANG !== "bn") return fmtDate(d, { hour: "numeric", minute: "2-digit", hour12: true });
  return `${dayPart(d.getHours())} ${num(d.getHours() % 12 || 12)}:${num(d.getMinutes()).padStart(2, "০")}`;
}
const fmtDateTime = d => `${fmtDate(d, { day: "numeric", month: "short" })}, ${fmtTime(d)}`;
function ago(d) {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return t("just now", "এইমাত্র");
  if (s < 3600) return t(`${Math.floor(s / 60)} min ago`, `${num(Math.floor(s / 60))} মিনিট আগে`);
  if (s < 86400) return t(`${Math.floor(s / 3600)} h ago`, `${num(Math.floor(s / 3600))} ঘণ্টা আগে`);
  if (s < 604800) return t(`${Math.floor(s / 86400)} d ago`, `${num(Math.floor(s / 86400))} দিন আগে`);
  return fmtDate(d);
}

/* ---------- DOM ---------- */
/** h("div.card", {onclick}, child, "text"): text is always inserted as text, never as HTML. */
function h(spec, props, ...children) {
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) { children.unshift(props); props = null; }
  const [tag, ...classes] = spec.split(".");
  const el = document.createElement(tag || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className += " " + v;
    else if (k === "value" || k === "checked" || k === "disabled") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, children);
  return el;
}
function add(el, children) {
  for (const c of [children].flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
const fill = (el, ...children) => { el.replaceChildren(); return add(el, children); };
function icon(name, cls = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon " + cls);
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name] || "";   // ICONS is a fixed local list, never user input
  return svg;
}
const button = (label, { icon: ic, kind = "", ...props } = {}) =>
  h("button", { type: "button", class: "btn " + kind, ...props }, ic && icon(ic), label && h("span", label));
const iconButton = (label, ic, props = {}) =>
  h("button.icon-btn", { type: "button", title: label, "aria-label": label, ...props }, icon(ic));
/** Turns http(s) addresses in user text into links. */
const linkify = text => String(text || "").split(/(https?:\/\/[^\s<>"]+)/g)
  .map((p, i) => (i % 2 ? h("a", { href: p, target: "_blank", rel: "noopener noreferrer nofollow" }, p) : p));
const chips = list => (list && list.length ? h("div.chips", list.map(x => h("span.chip", x))) : null);
const metaLine = (...parts) => h("div.meta", parts.flat().filter(Boolean).map(p => h("span", p)));

function toast(message, bad) {
  const box = document.getElementById("toasts");
  const el = h("div.toast", { role: bad ? "alert" : "status", class: bad ? "bad" : "" }, icon(bad ? "circle-alert" : "circle-check"), h("span", message));
  box.append(el);
  setTimeout(() => el.remove(), bad ? 7000 : 3800);
}

/* ---------- Supabase ---------- */
const configured = /^https?:\/\/.+/.test(CONFIG.supabaseUrl || "") && !!CONFIG.supabaseKey;
const db = configured
  ? supabase.createClient(CONFIG.supabaseUrl.replace(/\/+$/, ""), CONFIG.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" }
    })
  : null;

/** Signed-in person: { profile, settings, likes, bookmarks, following } */
const me = { profile: null, settings: null, likes: new Set(), marks: new Map(), following: new Set() };
const uid = () => me.profile?.id;
const isAdmin = () => me.profile?.role === "admin";


function errorText(e) {
  const m = typeof e === "string" ? e : String(e?.message || "");
  // The database is older than the website: a column, table or function is missing.
  const file = /campus_/.test(m) ? "update-map.sql" : /doctor|appointment|medicine|ambulance|emergency|referral|blood|counselor|donor/.test(m) ? "update-medical.sql" : "update-approval.sql";
  if (["42703", "42P01", "42883", "PGRST200", "PGRST202", "PGRST204", "PGRST205"].includes(e?.code))
    return t("The database needs an update. In the Supabase SQL Editor, run supabase/" + file + ", then reload this page.", "ডাটাবেস আপডেট করা দরকার। Supabase-এর SQL Editor-এ supabase/" + file + " চালিয়ে পেজটি রিফ্রেশ করুন।") + ` [${m}]`;
  if (/failed to fetch|networkerror|load failed/i.test(m)) return t("Can't reach the server. Check your internet connection and try again.", "সার্ভারে পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।");
  if (/only the site owner/i.test(m)) return t("Only the site owner can add or remove admins.", "শুধু সাইটের মালিক অ্যাডমিন যোগ বা বাদ দিতে পারেন।");
  if (/site owner cannot/i.test(m)) return t("The site owner can't be changed here.", "সাইটের মালিককে এখান থেকে বদলানো যায় না।");
  if (e?.code === "42501" || /row-level security|permission denied/i.test(m)) return t("You don't have permission to do that.", "এই কাজের অনুমতি আপনার নেই।") + ` [${m}]`;
  if (e?.code === "23505") return t("That already exists.", "এটা আগে থেকেই আছে।");
  if (e?.code === "23514") return t("One of the fields has a value that isn't allowed. Check the form and try again.", "ফর্মের কোনো একটি ঘরে গ্রহণযোগ্য নয় এমন তথ্য আছে। দেখে আবার চেষ্টা করুন।");
  return m || t("Something didn't work. Try again.", "কাজটি হয়নি। আবার চেষ্টা করুন।");
}
/** Awaits a Supabase call and returns its data, or throws. */
async function q(call) {
  const { data, error } = await call;
  if (error) throw error;
  return data;
}
/** Runs an action, shows any error, returns true on success. */
async function attempt(fn, done) {
  try { await fn(); if (done) toast(done); return true; }
  catch (e) { console.error(e); toast(errorText(e), true); return false; }
}

const PERSON = "id,full_name,department,avatar_path,role";
/** Removes characters that have a meaning in PostgREST filters. */
const term = s => s.trim().replace(/[%_*,()\\"]/g, " ").replace(/\s+/g, " ").trim();
const like = s => `%${term(s)}%`;

/* ---------- Files ---------- */
const IMAGE = { types: ["image/jpeg", "image/png", "image/webp"], mb: 2 };
const DOCUMENT = {
  types: [...IMAGE.types, "application/pdf", "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation"], mb: 20
};
function checkFile(file, rule) {
  if (!rule.types.includes(file.type)) return rule === IMAGE
    ? t("Choose a JPG, PNG or WEBP image.", "JPG, PNG বা WEBP ছবি বেছে নিন।")
    : t("Choose a PDF, PowerPoint or image file.", "PDF, PowerPoint বা ছবি বেছে নিন।");
  if (file.size > rule.mb * 1048576) return t(`The file must be ${rule.mb} MB or smaller.`, `ফাইল সর্বোচ্চ ${num(rule.mb)} MB হতে পারবে।`);
  return null;
}
async function upload(bucket, folder, file) {
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  const path = `${uid()}/${folder}/${newId()}.${ext}`;
  await q(db.storage.from(bucket).upload(path, file, { contentType: file.type }));
  return path;
}
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
function privateImage(bucket, path, alt) {
  const img = h("img", { alt, loading: "lazy" });
  const wrap = h("button.photo", { type: "button", "aria-label": t("Open photo", "ছবি খুলুন"), onclick: () => img.src && openDialog(alt, h("img.full-photo", { src: img.src, alt }), "wide") }, img);
  q(db.storage.from(bucket).createSignedUrl(path, 3600)).then(d => { img.src = d.signedUrl; }).catch(() => wrap.remove());
  return wrap;
}
async function openFile(path) {
  const tab = window.open("", "_blank");     // opened before the request so browsers don't block it
  if (tab) tab.opener = null;
  const ok = await attempt(async () => {
    const { signedUrl } = await q(db.storage.from("uploads").createSignedUrl(path, 600));
    if (tab) tab.location.href = signedUrl; else location.href = signedUrl;
  });
  if (!ok) tab?.close();
}
const fileSize = b => (b > 1048576 ? `${num((b / 1048576).toFixed(1))} MB` : `${num(Math.max(1, Math.round(b / 1024)))} KB`);

/* ---------- People ---------- */
const TINTS = ["#0b6b57", "#8a3b12", "#255f99", "#7a2e5d", "#4d5b12", "#6a4a9c"];
function avatar(p, size = "") {
  const el = h("span.avatar", { class: size, "aria-hidden": "true" });
  const name = p?.full_name || "?";
  el.style.setProperty("--tint", TINTS[[...(p?.id || name)].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length]);
  if (p?.avatar_path) el.append(h("img", { src: db.storage.from("avatars").getPublicUrl(p.avatar_path).data.publicUrl, alt: "", onerror: e => e.target.replaceWith(name[0].toUpperCase()) }));
  else el.textContent = [...name][0].toUpperCase();
  return el;
}
const roleName = r => ({ student: t("Student", "শিক্ষার্থী"), teacher: t("Teacher", "শিক্ষক"), alumni: t("Alumni", "অ্যালামনাই"), admin: t("Admin", "অ্যাডমিন") })[r] || r;
const personName = p => p?.full_name || t("Former member", "সাবেক সদস্য");
const personLink = p => (p ? h("a.person-name", { href: "#/u/" + p.id }, p.full_name) : h("span.person-name", personName(p)));
const personRow = (p, sub, ...actions) =>
  h("div.person", avatar(p), h("div.person-text", personLink(p), h("div.meta", h("span", sub ?? [p?.department, p?.role !== "student" && roleName(p?.role)].filter(Boolean).join(", ")))), actions);

function followButton(id) {
  const btn = button("", { kind: "small" });
  const draw = () => { const on = me.following.has(id); btn.classList.toggle("quiet", on); btn.classList.toggle("primary", !on); btn.replaceChildren(on ? t("Following", "ফলো করছেন") : t("Follow", "ফলো করুন")); btn.setAttribute("aria-pressed", on); };
  btn.addEventListener("click", () => attempt(async () => {
    if (me.following.has(id)) { await q(db.from("follows").delete().eq("followee_id", id).eq("follower_id", uid())); me.following.delete(id); }
    else { await q(db.from("follows").insert({ followee_id: id })); me.following.add(id); }
    draw();
  }));
  draw();
  return btn;
}
/** kind: question | note | post */
function saveButton(kind, id) {
  const key = kind + id, btn = iconButton("", "bookmark");
  const draw = () => { const on = me.marks.has(key); btn.classList.toggle("on", on); btn.title = on ? t("Remove from saved", "সেভ থেকে সরান") : t("Save", "সেভ করুন"); btn.setAttribute("aria-label", btn.title); btn.setAttribute("aria-pressed", on); };
  btn.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); attempt(async () => {
    if (me.marks.has(key)) { await q(db.from("bookmarks").delete().eq("id", me.marks.get(key))); me.marks.delete(key); }
    else me.marks.set(key, (await q(db.from("bookmarks").insert({ [kind + "_id"]: id }).select("id").single())).id);
    draw();
  }); });
  draw();
  return btn;
}

/* ---------- Dialogs and menus ---------- */
function openDialog(title, body, cls = "") {
  const dlg = h("dialog.dialog", { class: cls, "aria-label": title },
    h("header", h("h2", title), iconButton(t("Close", "বন্ধ করুন"), "x", { onclick: () => dlg.close() })), h("div.dialog-body", body));
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
function confirmDialog(title, text, action) {
  return new Promise(resolve => {
    let answer = false;
    const dlg = openDialog(title, [h("p", text), h("div.row.end",
      button(t("Cancel", "বাতিল"), { kind: "quiet", onclick: () => dlg.close() }),
      button(action, { kind: "danger", onclick: () => { answer = true; dlg.close(); } }))], "narrow");
    dlg.addEventListener("close", () => resolve(answer));
  });
}
async function removeRow(table, id, what, after) {
  if (!await confirmDialog(t("Delete this?", "এটা মুছে ফেলবেন?"), what, t("Delete", "মুছে ফেলুন"))) return;
  if (await attempt(() => q(db.from(table).delete().eq("id", id)), t("Deleted", "মুছে ফেলা হয়েছে"))) after();
}
function menu(items) {
  const list = h("div.menu-list", { role: "menu" }, items.filter(Boolean).map(i =>
    h("button", { type: "button", role: "menuitem", class: i.danger ? "danger" : "", onclick: () => { box.open = false; i.run(); } }, icon(i.icon), h("span", i.label))));
  const box = h("details.menu", h("summary.icon-btn", { "aria-label": t("More actions", "আরও অপশন") }, icon("ellipsis")), list);
  return box;
}
document.addEventListener("click", e => document.querySelectorAll("details.menu[open]").forEach(d => { if (!d.contains(e.target)) d.open = false; }));

function reportDialog(type, id) {
  const dlg = openDialog(t("Report to admins", "অ্যাডমিনকে রিপোর্ট করুন"), form([
    { name: "reason", label: t("Reason", "কারণ"), type: "select", options: [["spam", t("Spam", "স্প্যাম")], ["copyright", t("Copyright", "কপিরাইট")], ["harassment", t("Harassment", "হয়রানি")], ["wrong", t("Wrong information", "ভুল তথ্য")], ["other", t("Other", "অন্যান্য")]] },
    { name: "details", label: t("Details", "বিস্তারিত"), type: "textarea", max: 1000 }
  ], t("Send report", "রিপোর্ট পাঠান"), async v => {
    const { error } = await db.from("reports").insert({ target_type: type, target_id: id, ...v });
    if (error?.code === "23505") toast(t("You already reported this.", "আপনি এটা আগেই রিপোর্ট করেছেন।"), true);
    else if (error) throw error;
    else toast(t("Report sent", "রিপোর্ট পাঠানো হয়েছে"));
    dlg.close();
  }), "narrow");
}

/* ---------- Forms ---------- */
let fieldId = 0;
/**
 * fields: { name, label, type, value, options, required, max, min, help, half, rule, list, transform }
 * onSubmit receives trimmed values; empty strings become null.
 */
function form(fields, submitLabel, onSubmit, extra) {
  const inputs = {};
  const err = h("p.form-error", { role: "alert", hidden: true });
  const submit = h("button.btn.primary", { type: "submit" }, submitLabel);
  const nodes = fields.filter(Boolean).map(f => {
    if (f instanceof Node) return f;
    const id = "f" + ++fieldId;
    const common = { id, name: f.name, required: f.required, placeholder: f.placeholder, autocomplete: f.autocomplete || "off", "aria-describedby": f.help ? id + "h" : null };
    let input, control;
    if (f.type === "select") input = h("select", { id, name: f.name, required: f.required }, f.options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h("option", { value: v }, l); }));
    else if (f.type === "textarea") input = h("textarea", { ...common, maxlength: f.max, rows: f.rows || 4 });
    else if (f.type === "checkbox") input = h("input", { id, type: "checkbox", name: f.name });
    else if (f.type === "file") input = h("input", { id, type: "file", name: f.name, accept: f.rule.types.join(","), required: f.required });
    else input = h("input", { ...common, type: f.type || "text", maxlength: f.max, minlength: f.min, inputmode: f.inputmode, list: f.list && id + "l", step: f.step });
    if (f.type === "checkbox") input.checked = !!f.value;
    else if (f.type !== "file" && f.value !== undefined && f.value !== null) input.value = f.value;
    if (f.oninput) input.addEventListener("input", () => f.oninput(input.value, inputs));
    inputs[f.name] = input;
    if (f.type === "checkbox") return h("label.check", { for: id }, input, h("span", f.label, f.help && h("small", f.help)));
    control = input;
    if (f.type === "password") {
      const eye = iconButton(t("Show password", "পাসওয়ার্ড দেখুন"), "eye", { onclick: () => { const show = input.type === "password"; input.type = show ? "text" : "password"; eye.replaceChildren(icon(show ? "eye-off" : "eye")); } });
      control = h("div.with-button", input, eye);
    }
    if (f.suffix) control = h("div.with-suffix", input, h("span", f.suffix));
    return h("div.field", { class: f.half ? "half" : "" }, h("label", { for: id }, f.label, !f.required && !f.noOptional && f.type !== "select" && h("small", t("optional", "ঐচ্ছিক"))), control,
      f.list && h("datalist", { id: id + "l" }, f.list.map(o => h("option", { value: o }))), f.help && h("small.help", { id: id + "h" }, f.help));
  });
  const el = h("form.form", { novalidate: false }, nodes, extra, err, h("div.row.end", submit));
  el.addEventListener("submit", async e => {
    e.preventDefault();
    err.hidden = true;
    const values = {};
    for (const f of fields.filter(x => x && !(x instanceof Node))) {
      const i = inputs[f.name];
      if (f.type === "checkbox") values[f.name] = i.checked;
      else if (f.type === "file") {
        const file = i.files[0] || null;
        const problem = file && checkFile(file, f.rule);
        if (problem) { err.textContent = problem; err.hidden = false; i.focus(); return; }
        values[f.name] = file;
      } else {
        const v = f.type === "password" ? i.value : i.value.trim();
        values[f.name] = f.transform ? f.transform(v) : v === "" ? null : v;
      }
    }
    submit.disabled = true; submit.classList.add("busy");
    try { await onSubmit(values, el); }
    catch (x) { if (x.code || x.status) console.error(x); err.textContent = errorText(x); err.hidden = false; }
    finally { submit.disabled = false; submit.classList.remove("busy"); }
  });
  el.inputs = inputs;
  return el;
}
const toList = v => [...new Set(String(v || "").split(/[,\n]/).map(x => x.trim()).filter(Boolean))].slice(0, 20);
const courseCode = v => v.toUpperCase().replace(/\s+/g, "");
const toLink = v => (!v ? null : /^https:\/\//i.test(v) ? v : "https://" + v.replace(/^[a-z]+:\/\//i, ""));

const DEPARTMENTS = ["CSE", "SWE", "EEE", "CIS", "MCT", "ITM", "ICE", "Civil Engineering", "Textile Engineering", "Architecture", "ESDM", "Business Administration", "Accounting", "Tourism & Hospitality", "Entrepreneurship", "Real Estate", "English", "Law", "Journalism", "Development Studies", "Pharmacy", "Public Health", "NFE", "Agricultural Science", "PESS", "GED"];
function semesters() {
  const y = new Date().getFullYear(), out = [];
  for (let i = y + 1; i > y - 9; i--) out.push(`Fall ${i}`, `Summer ${i}`, `Spring ${i}`);
  const now = `${["Spring", "Summer", "Fall"][Math.floor(new Date().getMonth() / 4)]} ${y}`;
  return out.slice(out.indexOf(now));
}

/* ---------- Page pieces ---------- */
const pageHead = (title, ...actions) => h("header.page-head", h("h1", title), h("div.row", actions));
const empty = (ic, title, text, action) => h("div.empty", icon(ic), h("h3", title), text && h("p", text), action);
const loading = () => h("div.loading", { role: "status", "aria-label": t("Loading", "লোড হচ্ছে") }, h("i"), h("i"), h("i"));
/** Loads into a container and shows a retry button if it fails. */
async function load(box, fn) {
  if (!box.childElementCount) box.append(loading());
  try { const out = await fn(); fill(box, out); }
  catch (e) {
    console.error(e);
    fill(box, empty("circle-alert", t("This couldn't be loaded", "লোড করা যায়নি"), errorText(e), button(t("Try again", "আবার চেষ্টা করুন"), { onclick: () => { fill(box); load(box, fn); } })));
  }
}
const PAGE = 20;
/** A list with a "Load more" button. getPage(from, to) returns rows. */
function pagedList(getPage, renderRow, emptyNode, cls = "stack") {
  const box = h("div"), list = h("div", { class: cls });
  let from = 0;
  async function more(btn) {
    const rows = await getPage(from, from + PAGE);         // one extra row tells us if there is more
    btn?.remove();
    rows.slice(0, PAGE).forEach((r, i) => list.append(renderRow(r, from + i)));
    from += PAGE;
    if (rows.length > PAGE) { const b = button(t("Load more", "আরও দেখুন"), { kind: "quiet block", onclick: () => attempt(() => more(b)) }); box.append(b); }
  }
  load(box, async () => { from = 0; list.replaceChildren(); const b = []; await more(); if (!list.childElementCount) return emptyNode; b.push(list, ...[...box.children].filter(x => x.matches(".block"))); return b; });
  return box;
}
const debounce = (fn, ms = 300) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };
const searchBox = (placeholder, onSearch, value = "") => h("label.search", icon("search"), h("input", { type: "search", placeholder, "aria-label": placeholder, value, oninput: debounce(e => onSearch(e.target.value)) }));
const pick = (label, options, onchange, value = "") => { const s = h("select", { "aria-label": label, onchange: e => onchange(e.target.value) }, h("option", { value: "" }, label), options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h("option", { value: v }, l); })); s.value = value; return s; };
function tabs(items, active, onpick) {
  return h("div.tabs", { role: "tablist" }, items.map(([k, l, n]) => h("button", { type: "button", role: "tab", "aria-selected": String(k === active), onclick: () => onpick(k) }, l, n > 0 && h("b.count", num(n)))));
}
const go = path => { if (location.hash === "#" + path) render(); else location.hash = path; };
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t("Copied", "কপি হয়েছে")); }
  catch { toast(t("Copying isn't available here. Select the text and copy it.", "এখানে কপি করা যাচ্ছে না। লেখা সিলেক্ট করে কপি করুন।"), true); }
}
