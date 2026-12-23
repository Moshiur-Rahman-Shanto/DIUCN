/* Campus map: places, the offices inside them, and directions. */
"use strict";

const CAMPUS = [23.87675, 90.32135];
/** Edges of img/campus-map.svg: south-west and north-east corners. */
const CAMPUS_BOUNDS = [[23.873942, 90.317208], [23.882027, 90.325539]];
const KINDS = { academic: ["school", () => t("Academic", "একাডেমিক")], office: ["building-2", () => t("Offices", "অফিস")], hall: ["bed-double", () => t("Halls", "হল")], food: ["utensils", () => t("Food", "খাবার")], sports: ["dumbbell", () => t("Sports", "খেলাধুলা")], medical: ["heart-pulse", () => t("Medical", "চিকিৎসা")], prayer: ["moon-star", () => t("Prayer", "নামাজ")], transport: ["bus", () => t("Transport", "পরিবহন")], gate: ["door-open", () => t("Gates", "গেট")], other: ["map-pin", () => t("Other", "অন্যান্য")] };
const placeName = p => (LANG === "bn" && p.name_bn) || p.name;
const levelName = l => (l === "G" ? t("Ground level", "নিচতলা (G)") : t("Level ", "লেভেল ") + (LANG === "bn" ? l.replace(/\d/g, d => num(+d)) : l));

/** The map library is loaded only when someone opens the map. */
let leafletReady = null;
function loadLeaflet() {
  leafletReady ??= new Promise((resolve, reject) => {
    document.head.append(h("link", { rel: "stylesheet", href: "vendor/leaflet.css" }));
    document.head.append(h("script", { src: "vendor/leaflet.js", onload: () => resolve(window.L), onerror: () => { leafletReady = null; reject(new Error(t("The map couldn't be loaded. Reload the page.", "ম্যাপ লোড হয়নি। পেজটি রিফ্রেশ করুন।"))); } }));
  });
  return leafletReady;
}
function metres(a, b) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r;
  return Math.hypot(x, y) * 6371000;
}
const distance = m => (m < 1000 ? t(`${Math.round(m / 10) * 10} m away`, `${num(Math.round(m / 10) * 10)} মিটার দূরে`) : t(`${(m / 1000).toFixed(1)} km away`, `${num((m / 1000).toFixed(1))} কিমি দূরে`));

pages.map = (root, arg) => {
  let places = [], map = null, L = null, here = null, hereDot = null, selected = null, placing = null, search = "", kind = "";
  const pins = new Map();
  const canvas = h("div.map-canvas", { role: "application", "aria-label": t("Campus map", "ক্যাম্পাস ম্যাপ") }), prompt = h("div.map-prompt", { hidden: true }), side = h("div.map-list"), kindsBar = h("div.kinds");
  const searchInput = searchBox(t("Building, office or room", "ভবন, অফিস বা রুম"), v => { search = v.trim().toLowerCase(); selected = null; draw(); });
  add(root, [pageHead(t("Campus map", "ক্যাম্পাস ম্যাপ"), button(t("Find a room", "রুম খুঁজুন"), { icon: "door-open", kind: "quiet", onclick: () => go("/rooms") }), isAdmin() && button(t("Add place", "জায়গা যোগ করুন"), { icon: "plus", kind: "primary", onclick: () => editPlace() })),
    h("div.map-layout", h("div.map-frame", canvas, prompt, button(t("My location", "আমার অবস্থান"), { icon: "locate-fixed", kind: "small map-locate", onclick: locate })), h("aside.map-side", searchInput, kindsBar, side))]);

  const hits = p => p.offices.filter(o => search && [o.name, o.name_bn, o.room].join(" ").toLowerCase().includes(search));
  const matches = p => (!kind || p.kind === kind) && (!search || [p.name, p.name_bn, p.description].join(" ").toLowerCase().includes(search) || hits(p).length > 0);
  const where = o => [o.level && levelName(o.level), o.room && t("Room ", "রুম ") + o.room].filter(Boolean).join(", ");

  function draw() {
    const used = [...new Set(places.map(p => p.kind))];
    fill(kindsBar, [["", t("All", "সব")], ...Object.entries(KINDS).filter(([k]) => used.includes(k)).map(([k, v]) => [k, v[1]()])].map(([k, l]) => h("button.kind", { type: "button", "aria-pressed": String(k === kind), onclick: () => { kind = k; selected = null; draw(); } }, l)));
    const shown = places.filter(matches);
    pins.forEach((pin, id) => { const on = shown.some(p => p.id === id); pin.getElement()?.classList.toggle("dim", !on); pin.getElement()?.classList.toggle("picked", selected?.id === id); pin.setZIndexOffset(selected?.id === id ? 1000 : 0); });
    if (selected) return fill(side, detail(selected));
    const on = shown.filter(p => p.lat !== null), off = shown.filter(p => p.lat === null);
    const row = p => h("button.place-row", { type: "button", onclick: () => pick_(p) }, icon(KINDS[p.kind][0]), h("span.grow", h("strong", placeName(p)), hits(p).slice(0, 4).map(o => h("small", [LANG === "bn" && o.name_bn || o.name, where(o)].filter(Boolean).join(", "))), !search && here && p.lat !== null && h("small", distance(metres(here, [p.lat, p.lng])))));
    fill(side, !shown.length && empty("map-pin", t("Nothing found", "কিছু পাওয়া যায়নি"), t("Try another name, such as Proctor or Library.", "অন্য নামে খুঁজুন, যেমন প্রক্টর বা লাইব্রেরি।")), on.map(row), off.length > 0 && [h("h3", t("Not placed on the map yet", "ম্যাপে এখনও বসানো হয়নি")), off.map(row)]);
  }
  function pick_(p) { selected = p; draw(); side.scrollTop = 0; if (p.lat !== null && map) map.setView([p.lat, p.lng], Math.max(map.getZoom(), 18)); }
  function detail(p) {
    const levels = [...new Set(p.offices.map(o => o.level || ""))].sort((a, b) => (a === "G" ? 0 : parseInt(a, 10) || 99) - (b === "G" ? 0 : parseInt(b, 10) || 99));
    return [h("button.back", { type: "button", onclick: () => { selected = null; draw(); } }, icon("arrow-left"), t("All places", "সব জায়গা")),
      h("div.place-head", icon(KINDS[p.kind][0]), h("div", h("h2", placeName(p)), metaLine(KINDS[p.kind][1](), here && p.lat !== null && distance(metres(here, [p.lat, p.lng]))))),
      p.description && h("p.pre", p.description),
      p.lat === null ? h("div.notice.warn", icon("map-pin"), h("p", isAdmin() ? t("Press “Set position”, then click the building on the map.", "“অবস্থান দিন” চেপে ম্যাপে ভবনটিতে ক্লিক করুন।") : t("An admin hasn't placed this on the map yet.", "অ্যাডমিন এটা এখনও ম্যাপে বসাননি।")))
        : h("a.btn.primary", { href: `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=walking`, target: "_blank", rel: "noopener noreferrer" }, icon("navigation"), h("span", t("Get directions", "যাওয়ার পথ দেখুন"))),
      isAdmin() && h("div.row", button(p.lat === null ? t("Set position", "অবস্থান দিন") : t("Move", "সরান"), { kind: "small", icon: "map-pin", onclick: () => place(p) }), button(t("Edit", "এডিট"), { kind: "small", icon: "pencil", onclick: () => editPlace(p) }), button(t("Add office", "অফিস যোগ"), { kind: "small", icon: "plus", onclick: () => editOffice(p) }), iconButton(t("Delete place", "জায়গা মুছুন"), "trash-2", { onclick: () => removeRow("campus_places", p.id, placeName(p), () => { selected = null; refresh(); }) })),
      levels.map(l => [h("h3", l ? levelName(l) : t("Offices", "অফিস")), h("ul.offices", p.offices.filter(o => (o.level || "") === l).map(o => h("li", { class: hits(p).includes(o) ? "hit" : "" }, h("span.grow", LANG === "bn" && o.name_bn || o.name), o.room && h("small", t("Room ", "রুম ") + o.room), isAdmin() && [iconButton(t("Edit", "এডিট"), "pencil", { onclick: () => editOffice(p, o) }), iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("campus_offices", o.id, o.name, refresh) })])))]),
      p.offices.length > 0 && h("p.source", t("From DIU's published layout plans. Tell an admin if an office has moved.", "DIU-এর প্রকাশিত layout plan অনুযায়ী। কোনো অফিস সরে গেলে অ্যাডমিনকে জানান।"))];
  }
  function drawPins() {
    pins.forEach(p => p.remove()); pins.clear();
    for (const p of places.filter(x => x.lat !== null)) {
      const pin = L.marker([p.lat, p.lng], { title: placeName(p), alt: placeName(p), keyboard: true, icon: L.divIcon({ className: "pin", iconSize: null, html: h("div", icon(KINDS[p.kind][0]), h("span", placeName(p))) }) }).addTo(map);
      pin.on("click", () => (placing ? null : pick_(p))); pins.set(p.id, pin);
    }
  }
  /** Admin: the next click on the map sets the position. */
  function place(p) {
    placing = p; prompt.hidden = false; canvas.classList.add("placing");
    fill(prompt, h("span", t(`Click where “${placeName(p)}” is`, `“${placeName(p)}” যেখানে, সেখানে ক্লিক করুন`)), button(t("Cancel", "বাতিল"), { kind: "small", onclick: stopPlacing }));
    canvas.scrollIntoView({ block: "nearest" });
  }
  function stopPlacing() { placing = null; prompt.hidden = true; canvas.classList.remove("placing"); }
  function editPlace(p) {
    const d = openDialog(p ? t("Edit place", "জায়গা এডিট") : t("Add place", "জায়গা যোগ করুন"), form([
      { name: "name", label: t("Name in English", "ইংরেজি নাম"), required: true, min: 2, max: 80, value: p?.name, half: true }, { name: "name_bn", label: t("Name in Bangla", "বাংলা নাম"), max: 80, value: p?.name_bn, half: true },
      { name: "kind", label: t("Type", "ধরন"), type: "select", options: Object.entries(KINDS).map(([k, v]) => [k, v[1]()]), value: p?.kind }, { name: "description", label: t("Description", "বর্ণনা"), type: "textarea", rows: 3, max: 600, value: p?.description }
    ], t("Save place", "জায়গা সেভ করুন"), async v => {
      const row = await q((p ? db.from("campus_places").update(v).eq("id", p.id) : db.from("campus_places").insert(v)).select("id").single());
      d.close(); await refresh(row.id); if (!p) place(selected);
    }));
  }
  function editOffice(p, o) {
    const d = openDialog(o ? t("Edit office", "অফিস এডিট") : t("Add office", "অফিস যোগ করুন"), form([
      { name: "name", label: t("Name in English", "ইংরেজি নাম"), required: true, min: 2, max: 100, value: o?.name }, { name: "name_bn", label: t("Name in Bangla", "বাংলা নাম"), max: 100, value: o?.name_bn }, { name: "level", label: t("Level", "লেভেল"), max: 10, value: o?.level, half: true, placeholder: "G, 1, 2" }, { name: "room", label: t("Room", "রুম"), max: 30, value: o?.room, half: true }
    ], t("Save office", "অফিস সেভ করুন"), async v => { await q(o ? db.from("campus_offices").update(v).eq("id", o.id) : db.from("campus_offices").insert({ ...v, place_id: p.id })); d.close(); await refresh(p.id); }), "narrow");
  }
  async function refresh(id = selected?.id) {
    places = await q(db.from("campus_places").select("*,offices:campus_offices(*)").order("name"));
    selected = places.find(p => p.id === id) || null; if (map) drawPins(); draw();
  }
  function locate() {
    if (!navigator.geolocation) return toast(t("This browser can't share your location.", "এই ব্রাউজার থেকে অবস্থান জানা যাচ্ছে না।"), true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      here = [coords.latitude, coords.longitude]; if (!map) return; hereDot?.remove();
      hereDot = L.circleMarker(here, { radius: 9, color: "#fff", weight: 3, fillColor: "#1a73e8", fillOpacity: 1 }).addTo(map).bindTooltip(t("You are here", "আপনি এখানে")); draw();
      if (!L.latLngBounds(CAMPUS_BOUNDS).contains(here)) toast(t("You're outside the campus: ", "আপনি ক্যাম্পাসের বাইরে: ") + distance(metres(here, CAMPUS))); else map.setView(here, 18);
    }, () => toast(t("Allow location access in your browser to see where you are.", "আপনার অবস্থান দেখতে ব্রাউজারে লোকেশনের অনুমতি দিন।"), true), { enableHighAccuracy: true, timeout: 12000 });
  }

  let gone = false;
  onLeave(() => { gone = true; map?.remove(); map = null; });
  load(side, async () => {
    await refresh(); const wanted = decodeURIComponent(arg || "").toLowerCase();
    selected = places.find(p => wanted && [p.name, p.name_bn].some(n => n?.toLowerCase() === wanted)) || null;
    draw(); startMap(); return [...side.childNodes];
  });
  function startMap() { loadLeaflet().then(lib => {
    if (gone || map) return; L = lib;
    map = L.map(canvas, { center: CAMPUS, zoom: canvas.clientWidth < 500 ? 16 : 17, minZoom: 15, maxZoom: 20, maxBounds: L.latLngBounds(CAMPUS_BOUNDS).pad(.15), maxBoundsViscosity: .8 });
    map.attributionControl.setPrefix(false);
    // The drawing is part of the website, so the map needs no outside server.
    L.imageOverlay("img/campus-map.svg", CAMPUS_BOUNDS, { alt: "" }).addTo(map);
    map.attributionControl.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>');
    map.on("click", e => { if (!placing) return; const p = placing; stopPlacing(); attempt(async () => { await q(db.from("campus_places").update({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }).eq("id", p.id)); await refresh(p.id); }, t("Position saved", "অবস্থান সেভ হয়েছে")); });
    drawPins(); draw(); if (selected) pick_(selected);
  }).catch(e => { console.error(e); toast(e.message, true); }); }
};
