/* Feed, posts, groups, people, profiles, messages, notifications, search. */
"use strict";
const pages = {};

/* ---------- Posts ---------- */
const POST = `*,author:directory!author_id(${PERSON}),post_likes(count),post_comments(count)`;
function composer(groupId, onPosted) {
  const text = h("textarea", { rows: 2, maxlength: 3000, placeholder: groupId ? t("Write to the group", "গ্রুপে লিখুন") : t("Share a question, note or campus update", "প্রশ্ন, নোট বা ক্যাম্পাসের খবর শেয়ার করুন"), "aria-label": t("New post", "নতুন পোস্ট") });
  const file = h("input", { type: "file", accept: IMAGE.types.join(","), hidden: true });
  const preview = h("div.preview", { hidden: true });
  const audience = h("select.slim", { "aria-label": t("Who can see this", "কে দেখতে পারবে") }, h("option", { value: "campus" }, t("All of campus", "পুরো ক্যাম্পাস")), h("option", { value: "followers" }, t("Followers only", "শুধু ফলোয়ার")));
  const clear = () => { file.value = ""; preview.hidden = true; preview.replaceChildren(); };
  file.onchange = () => {
    const f = file.files[0]; if (!f) return clear();
    const bad = checkFile(f, IMAGE); if (bad) { toast(bad, true); return clear(); }
    fill(preview, h("img", { src: URL.createObjectURL(f), alt: "" }), iconButton(t("Remove photo", "ছবি সরান"), "x", { onclick: clear })); preview.hidden = false;
  };
  const post = button(t("Post", "পোস্ট করুন"), { kind: "primary", onclick: async () => {
    const body = text.value.trim(), f = file.files[0];
    if (!body && !f) return text.focus();
    post.disabled = true;
    await attempt(async () => {
      const image_path = f ? await upload("uploads", "posts", f) : null;
      const row = await q(db.from("posts").insert({ body, image_path, audience: groupId ? "campus" : audience.value, group_id: groupId || null }).select(POST).single());
      text.value = ""; clear(); onPosted(row);
    }, t("Posted", "পোস্ট হয়েছে"));
    post.disabled = false;
  } });
  return h("section.panel.composer", h("div.row.between", h("div.person", avatar(me.profile), h("strong", me.profile.full_name)), post), text, preview,
    h("div.row.between", h("div", file, button(t("Add photo", "ছবি দিন"), { icon: "image", kind: "small", onclick: () => file.click() })), !groupId && audience));
}
function postCard(p, open) {
  let likes = p.post_likes[0].count, comments = p.post_comments[0].count;
  const thread = h("div.thread", { hidden: !open });
  const likeBtn = h("button.act", { type: "button" }), talkBtn = h("button.act", { type: "button" });
  const draw = () => {
    const on = me.likes.has(p.id);
    likeBtn.className = "act" + (on ? " liked" : ""); likeBtn.setAttribute("aria-pressed", on); likeBtn.setAttribute("aria-label", t("Like", "লাইক"));
    fill(likeBtn, icon("heart"), num(likes)); fill(talkBtn, icon("message-circle"), num(comments)); talkBtn.setAttribute("aria-label", t("Comments", "মন্তব্য"));
  };
  likeBtn.onclick = () => attempt(async () => {
    if (me.likes.has(p.id)) { await q(db.from("post_likes").delete().eq("post_id", p.id).eq("user_id", uid())); me.likes.delete(p.id); likes--; }
    else { await q(db.from("post_likes").insert({ post_id: p.id })); me.likes.add(p.id); likes++; }
    draw();
  });
  const showThread = () => load(thread, async () => commentThread("post_comments", "post_id", p.id, n => { comments += n; draw(); }));
  talkBtn.onclick = () => { thread.hidden = !thread.hidden; if (!thread.hidden && !thread.childElementCount) showThread(); };
  if (open) showThread();
  draw();
  const mine = p.author_id === uid();
  const card = h("article.panel.post",
    h("header", avatar(p.author), h("div", personLink(p.author), metaLine(h("a", { href: "#/post/" + p.id, title: fmtDateTime(p.created_at) }, ago(p.created_at)), p.audience === "followers" && t("Followers only", "শুধু ফলোয়ার"))),
      menu([
        { icon: "link", label: t("Copy link", "লিংক কপি করুন"), run: () => copyText(location.href.split("#")[0] + "#/post/" + p.id) },
        !mine && { icon: "flag", label: t("Report", "রিপোর্ট করুন"), run: () => reportDialog("post", p.id) },
        (mine || isAdmin()) && { icon: "trash-2", danger: true, label: t("Delete", "মুছে ফেলুন"), run: () => removeRow("posts", p.id, t("The post and its comments will be gone for good.", "পোস্ট ও এর সব মন্তব্য স্থায়ীভাবে মুছে যাবে।"), () => (open ? go("/") : card.remove())) }
      ])),
    p.body && h("p.post-body", linkify(p.body)), p.image_path && privateImage("uploads", p.image_path, t("Photo in post", "পোস্টের ছবি")),
    h("footer", likeBtn, talkBtn, saveButton("post", p.id)), thread);
  return card;
}
/** Comments for posts and notes. */
async function commentThread(table, key, id, changed) {
  const rows = await q(db.from(table).select(`*,author:directory!author_id(${PERSON})`).eq(key, id).order("created_at").limit(200));
  const list = h("div.comments");
  const row = c => { const el = h("div.comment", avatar(c.author, "s"), h("div", h("div.bubble", personLink(c.author), h("p", linkify(c.body))), h("div.meta", h("span", ago(c.created_at)),
    (c.author_id === uid() || isAdmin()) && h("button.link", { type: "button", onclick: () => removeRow(table, c.id, t("This comment will be deleted.", "মন্তব্যটি মুছে যাবে।"), () => { el.remove(); changed?.(-1); }) }, t("Delete", "মুছুন"))))); return el; };
  rows.forEach(c => list.append(row(c)));
  const input = h("input", { maxlength: 1000, placeholder: t("Write a comment", "মন্তব্য লিখুন"), "aria-label": t("Write a comment", "মন্তব্য লিখুন"), required: true });
  return [list, h("form.inline-form", { onsubmit: e => { e.preventDefault(); const body = input.value.trim(); if (!body) return; attempt(async () => {
    const c = await q(db.from(table).insert({ [key]: id, body }).select(`*,author:directory!author_id(${PERSON})`).single()); input.value = ""; list.append(row(c)); changed?.(1);
  }); } }, input, iconButton(t("Send", "পাঠান"), "send-horizontal", { type: "submit" }))];
}

pages.feed = root => {
  let mode = "all";
  const list = h("div"), tabBox = h("div");
  const draw = () => {
    fill(tabBox, tabs([["all", t("Everyone", "সবাই")], ["following", t("Following", "যাদের ফলো করেন")]], mode, k => { mode = k; draw(); }));
    fill(list, pagedList((a, b) => { let c = db.from("posts").select(POST).is("group_id", null).order("created_at", { ascending: false }).range(a, b); if (mode === "following") c = c.in("author_id", [uid(), ...[...me.following].slice(0, 200)]); return q(c); },
      p => postCard(p), empty("newspaper", t("No posts yet", "এখনও কোনো পোস্ট নেই"), mode === "following" ? t("Follow classmates to see their posts here.", "সহপাঠীদের ফলো করলে তাঁদের পোস্ট এখানে আসবে।") : t("Write the first one.", "প্রথম পোস্টটি আপনিই লিখুন।"))));
  };
  const side = h("aside.rail");
  add(root, h("div.with-rail", h("div", h("h1.sr", t("Home", "হোম")), composer(null, p => { mode === "all" || (mode = "all"); draw(); }), tabBox, list), side));
  draw();
  const today = h("section.panel"), people = h("section.panel");
  add(side, [today, people]);
  load(today, todayPanel);
  load(people, async () => {
    const rows = (await q(db.from("directory").select(PERSON).neq("id", uid()).order("created_at", { ascending: false }).limit(30))).filter(p => !me.following.has(p.id))
      .sort((a, b) => (b.department === me.profile.department) - (a.department === me.profile.department)).slice(0, 5);
    return [h("h2", t("People to follow", "যাদের ফলো করতে পারেন")), rows.length ? rows.map(p => personRow(p, undefined, followButton(p.id))) : h("p.muted", t("New classmates will show up here.", "নতুন সহপাঠীরা এলে এখানে দেখাবে।"))];
  });
};
async function todayPanel() {
  const now = new Date();
  const [classes, due] = await Promise.all([
    q(db.from("routine_entries").select("*").eq("day", now.getDay()).order("start_time")),
    q(db.from("deadlines").select("*").eq("is_done", false).lte("due_at", new Date(Date.now() + 3 * 864e5).toISOString()).order("due_at").limit(5))]);
  return [h("h2", fmtDate(now, { weekday: "long", day: "numeric", month: "long" })),
    h("h3", t("Classes", "ক্লাস")), classes.length ? h("ul.plain", classes.map(c => h("li", h("time", clock(c.start_time)), h("span", h("strong", c.course), c.room && h("small", c.room))))) : h("p.muted", t("No classes today.", "আজ কোনো ক্লাস নেই।"), " ", h("a", { href: "#/routine" }, t("Open routine", "রুটিন দেখুন"))),
    h("h3", t("Due soon", "সামনের ডেডলাইন")), due.length ? h("ul.plain", due.map(d => h("li", h("time", { class: new Date(d.due_at) < now ? "late" : "" }, dueIn(d.due_at)), h("span", h("strong", d.course), h("small", d.title))))) : h("p.muted", t("Nothing due in the next 3 days.", "আগামী ৩ দিনে কিছু জমা দেওয়ার নেই।"), " ", h("a", { href: "#/deadlines" }, t("Add a deadline", "ডেডলাইন যোগ করুন")))];
}
pages.post = (root, id) => {
  const box = h("div"); add(root, [backLink("/", t("Home", "হোম")), box]);
  load(box, async () => { const p = await q(db.from("posts").select(POST).eq("id", id).maybeSingle()); return p ? postCard(p, true) : empty("newspaper", t("This post isn't available", "পোস্টটি পাওয়া যাচ্ছে না"), t("It was deleted, or it's shared with a smaller group.", "এটা মুছে ফেলা হয়েছে, অথবা সবার জন্য নয়।")); });
};
const backLink = (path, label) => h("a.back", { href: "#" + path }, icon("arrow-left"), label);

/* ---------- Groups ---------- */
pages.groups = root => {
  const box = h("div");
  const create = () => { const d = openDialog(t("New study group", "নতুন স্টাডি গ্রুপ"), form([
    { name: "name", label: t("Name", "নাম"), required: true, min: 3, max: 80, placeholder: "CSE221 Study Club" }, { name: "description", label: t("What is it for?", "কী নিয়ে?"), type: "textarea", rows: 3, max: 300 }
  ], t("Create group", "গ্রুপ তৈরি করুন"), async v => { await q(db.from("groups").insert(v)); const g = await q(db.from("groups").select("id").eq("owner_id", uid()).order("created_at", { ascending: false }).limit(1).single()); d.close(); go("/group/" + g.id); })); };
  add(root, [pageHead(t("Study groups", "স্টাডি গ্রুপ"), button(t("New group", "নতুন গ্রুপ"), { kind: "primary", icon: "plus", onclick: create })), box]);
  load(box, async () => {
    const [groups, mine] = await Promise.all([q(db.from("groups").select("*,group_members(count)").order("created_at", { ascending: false }).limit(200)), q(db.from("group_members").select("group_id").eq("user_id", uid()))]);
    const joined = new Set(mine.map(m => m.group_id));
    if (!groups.length) return empty("users", t("No groups yet", "এখনও কোনো গ্রুপ নেই"), t("Start one for your course or section.", "আপনার কোর্স বা সেকশনের জন্য একটা শুরু করুন।"));
    return h("div.list", groups.sort((a, b) => joined.has(b.id) - joined.has(a.id)).map(g => h("a.list-row", { href: "#/group/" + g.id }, icon("users"), h("div.grow", h("strong", g.name), g.description && h("p", g.description), metaLine(t(`${g.group_members[0].count} members`, `${num(g.group_members[0].count)} জন সদস্য`))), joined.has(g.id) && h("span.tag.ok", t("Joined", "যুক্ত আছেন")))));
  });
};
pages.group = (root, id) => {
  const box = h("div"); add(root, [backLink("/groups", t("Study groups", "স্টাডি গ্রুপ")), box]);
  const show = () => load(box, async () => {
    const g = await q(db.from("groups").select(`*,group_members(user_id,member:directory!user_id(${PERSON}))`).eq("id", id).maybeSingle());
    if (!g) return empty("users", t("Group not found", "গ্রুপ পাওয়া যায়নি"));
    const inside = g.group_members.some(m => m.user_id === uid()), again = () => { fill(box); show(); };
    const list = h("div");
    const drawPosts = () => fill(list, pagedList((a, b) => q(db.from("posts").select(POST).eq("group_id", id).order("created_at", { ascending: false }).range(a, b)), p => postCard(p), empty("message-circle", t("No posts in this group yet", "গ্রুপে এখনও কোনো পোস্ট নেই"))));
    if (inside) drawPosts();
    return [pageHead(g.name,
      inside ? button(t("Leave", "গ্রুপ ছাড়ুন"), { kind: "quiet", onclick: () => attempt(() => q(db.from("group_members").delete().eq("group_id", id).eq("user_id", uid()))).then(again) }) : button(t("Join group", "গ্রুপে যোগ দিন"), { kind: "primary", onclick: () => attempt(() => q(db.from("group_members").insert({ group_id: id }))).then(again) }),
      (g.owner_id === uid() || isAdmin()) && iconButton(t("Delete group", "গ্রুপ মুছুন"), "trash-2", { onclick: () => removeRow("groups", id, t("The group and every post in it will be deleted.", "গ্রুপ ও এর সব পোস্ট মুছে যাবে।"), () => go("/groups")) })),
    g.description && h("p.lead", g.description),
    h("details.members", h("summary", t(`${g.group_members.length} members`, `${num(g.group_members.length)} জন সদস্য`)), g.group_members.filter(m => m.member).map(m => personRow(m.member))),
    inside ? [composer(id, drawPosts), list] : empty("lock", t("Join to read and post", "পড়তে ও লিখতে গ্রুপে যোগ দিন"))];
  });
  show();
};

/* ---------- People ---------- */
pages.people = root => {
  const list = h("div"); let s = "", dept = "";
  const draw = () => fill(list, pagedList((a, b) => {
    let c = db.from("directory").select(PERSON + ",batch,skills,is_locked").neq("id", uid()).order("full_name").range(a, b);
    if (term(s)) c = c.or(`full_name.ilike."${like(s)}",student_id.ilike."${like(s)}"`);
    if (dept) c = c.eq("department", dept);
    return q(c);
  }, p => h("div.list-row", personRow(p, [p.department, p.batch && t("Batch ", "ব্যাচ ") + p.batch, p.role !== "student" && roleName(p.role)].filter(Boolean).join(", "), p.is_locked && h("span.tag", icon("lock"), t("Locked", "লক করা")), followButton(p.id))),
    empty("user-search", t("No one matches that search", "এই নামে কাউকে পাওয়া যায়নি"), t("Try part of a name or a student ID.", "নামের অংশ বা স্টুডেন্ট আইডি দিয়ে দেখুন।")), "list"));
  add(root, [pageHead(t("People", "মানুষ")), h("div.filters", searchBox(t("Name or student ID", "নাম বা স্টুডেন্ট আইডি"), v => { s = v; draw(); }), pick(t("All departments", "সব ডিপার্টমেন্ট"), DEPARTMENTS, v => { dept = v; draw(); })), list]);
  draw();
};
pages.u = (root, id) => {
  const box = h("div"); add(root, box);
  load(box, async () => {
    const p = await q(db.from("directory").select("*").eq("id", id).maybeSingle());
    if (!p) return empty("user", t("This profile isn't available", "প্রোফাইলটি পাওয়া যাচ্ছে না"));
    const own = id === uid(), masked = p.is_locked && !own;
    const [followers, following, videos, blocked] = await Promise.all([
      db.from("follows").select("*", { count: "exact", head: true }).eq("followee_id", id), db.from("follows").select("*", { count: "exact", head: true }).eq("follower_id", id),
      masked ? [] : q(db.from("videos").select("*").eq("owner_id", id).order("created_at", { ascending: false })), q(db.from("blocks").select("blocked_id").eq("blocked_id", id).eq("blocker_id", uid()))]);
    const isBlocked = blocked.length > 0;
    const row = (l, v) => v && h("div", h("dt", l), h("dd", v));
    const posts = h("div");
    if (!masked && !isBlocked) fill(posts, h("h2", t("Posts", "পোস্ট")), pagedList((a, b) => q(db.from("posts").select(POST).eq("author_id", id).is("group_id", null).order("created_at", { ascending: false }).range(a, b)), x => postCard(x), h("p.muted", t("No posts yet.", "এখনও কোনো পোস্ট নেই।"))));
    return [h("section.panel.profile",
      h("div.profile-top", avatar(p, "l"), h("div.grow", h("h1", p.full_name), metaLine([p.designation, p.organization].filter(Boolean).join(", "), p.department, p.batch && t("Batch ", "ব্যাচ ") + p.batch, p.role !== "student" && roleName(p.role)),
        h("div.meta", h("span", t(`${followers.count} followers`, `${num(followers.count)} জন ফলোয়ার`)), h("span", t(`Following ${following.count}`, `${num(following.count)} জনকে ফলো করেন`)))),
        own ? button(t("Edit profile", "প্রোফাইল এডিট"), { icon: "pencil", onclick: () => go("/settings") }) : h("div.row", !isBlocked && followButton(id), !isBlocked && button(t("Message", "মেসেজ"), { icon: "message-square", kind: "small", onclick: () => go("/chat/" + id) }),
          menu([{ icon: "flag", label: t("Report", "রিপোর্ট করুন"), run: () => reportDialog("user", id) },
            { icon: "ban", danger: !isBlocked, label: isBlocked ? t("Unblock", "আনব্লক করুন") : t("Block", "ব্লক করুন"), run: async () => { await attempt(() => toggleBlock(id, isBlocked)); render(); } }]))),
      p.is_locked && h("div.notice", icon("lock"), h("p", own ? t("Your profile is locked. Others see only your name, photo and department.", "আপনার প্রোফাইল লক করা। অন্যরা শুধু নাম, ছবি ও ডিপার্টমেন্ট দেখে।") : t("This profile is locked.", "এই প্রোফাইল লক করা আছে।"))),
      p.bio && h("p", linkify(p.bio)),
      h("dl.facts", row(t("Student ID", "স্টুডেন্ট আইডি"), p.student_id), row(t("Phone", "ফোন"), p.phone), row(t("Address", "ঠিকানা"), p.address), row(t("Country", "দেশ"), p.country), row(t("Office hours", "অফিস আওয়ার"), p.office_hours), row(t("Link", "লিংক"), p.link && linkify(p.link)), row(t("Projects", "প্রজেক্ট"), p.projects.join(", "))),
      p.skills.length > 0 && [h("h3", t("Skills", "স্কিল")), chips(p.skills)], p.interests.length > 0 && [h("h3", t("Research interests", "গবেষণার আগ্রহ")), chips(p.interests)],
      !own && ["teacher", "alumni"].includes(p.role) && p.accepting_requests && button(p.role === "teacher" ? t("Request a meeting", "মিটিংয়ের অনুরোধ করুন") : t("Ask for mentorship", "মেন্টরশিপ চান"), { kind: "primary", icon: "calendar-plus", onclick: () => requestDialog(p) })),
    (videos.length > 0 || own) && h("section.panel", h("div.row.between", h("h2", t("Class videos", "ক্লাস ভিডিও")), own && button(t("Add video", "ভিডিও যোগ করুন"), { kind: "small", icon: "plus", onclick: videoDialog })),
      videos.length ? h("div.list.flush", videos.map(v => h("div.list-row", icon("circle-play"), h("a.grow", { href: v.url, target: "_blank", rel: "noopener noreferrer" }, h("strong", v.title), metaLine(v.course, own && { campus: t("All of campus", "পুরো ক্যাম্পাস"), followers: t("Followers only", "শুধু ফলোয়ার"), private: t("Only me", "শুধু আমি") }[v.privacy])), own && iconButton(t("Delete video", "ভিডিও মুছুন"), "trash-2", { onclick: () => removeRow("videos", v.id, v.title, render) })))) : h("p.muted", t("Add YouTube or Google Drive links to lectures you recorded.", "আপনার রেকর্ড করা ক্লাসের YouTube বা Google Drive লিংক যোগ করুন।"))),
    posts];
  });
};
async function toggleBlock(id, isBlocked) {
  if (isBlocked) await q(db.from("blocks").delete().eq("blocked_id", id).eq("blocker_id", uid()));
  else { await q(db.from("blocks").insert({ blocked_id: id })); if (me.following.delete(id)) await q(db.from("follows").delete().eq("followee_id", id).eq("follower_id", uid())); }
}
function videoDialog() {
  const d = openDialog(t("Add class video", "ক্লাস ভিডিও যোগ করুন"), form([
    { name: "title", label: t("Title", "শিরোনাম"), required: true, min: 3, max: 160 },
    { name: "url", label: t("Video link", "ভিডিও লিংক"), required: true, max: 390, transform: toLink, placeholder: "https://youtu.be/..." },
    { name: "course", label: t("Course code", "কোর্স কোড"), max: 20, half: true, transform: v => courseCode(v) || null },
    { name: "privacy", label: t("Who can see it", "কে দেখতে পারবে"), type: "select", half: true, options: [["campus", t("All of campus", "পুরো ক্যাম্পাস")], ["followers", t("Followers only", "শুধু ফলোয়ার")], ["private", t("Only me", "শুধু আমি")]] }
  ], t("Add video", "ভিডিও যোগ করুন"), async v => { await q(db.from("videos").insert(v)); d.close(); render(); }));
}

/* ---------- Messages ---------- */
pages.messages = root => { add(root, [pageHead(t("Messages", "মেসেজ"), button(t("New message", "নতুন মেসেজ"), { icon: "square-pen", kind: "primary", onclick: () => go("/people") })), conversationList()]); };
function conversationList(active) {
  const box = h("div");
  box.refresh = () => load(box, async () => {
    const rows = await q(db.rpc("my_conversations"));
    if (!rows.length) return empty("message-square", t("No messages yet", "এখনও কোনো মেসেজ নেই"), t("Open someone's profile to write to them.", "কারও প্রোফাইল খুলে তাঁকে মেসেজ দিন।"));
    const people = new Map((await q(db.from("directory").select(PERSON).in("id", rows.map(r => r.peer_id)))).map(p => [p.id, p]));
    return h("div.list", rows.map(r => h("a.list-row", { href: "#/chat/" + r.peer_id, class: (r.unread > 0 ? "unread " : "") + (r.peer_id === active ? "active" : "") }, avatar(people.get(r.peer_id)), h("div.grow.clip", h("strong", personName(people.get(r.peer_id))), h("p", (r.from_me ? t("You: ", "আপনি: ") : "") + (r.body || t("Photo", "ছবি")))), h("div.list-end", h("time", ago(r.created_at)), r.unread > 0 && h("b.count", num(r.unread))))));
  });
  box.refresh();
  return box;
}
pages.chat = (root, id) => {
  const log = h("div.chat-log", { role: "log", "aria-live": "polite" }), head = h("header.chat-head"), foot = h("div.chat-foot"), side = conversationList(id);
  const seen = new Set();
  add(root, h("div.chat", h("div.chat-side", side), h("section.chat-main", head, log, foot)));
  const bubble = m => { if (seen.has(m.id)) return; seen.add(m.id); log.querySelector(".empty,.loading")?.remove();
    log.append(h("div.msg", { class: m.sender_id === uid() ? "mine" : "" }, m.image_path && privateImage("chat", m.image_path, t("Photo in chat", "চ্যাটের ছবি")), m.body && h("p", linkify(m.body)), h("time", { title: fmtDateTime(m.created_at) }, fmtTime(m.created_at)))); log.scrollTop = log.scrollHeight; };
  const pair = `and(sender_id.eq.${uid()},recipient_id.eq.${id}),and(sender_id.eq.${id},recipient_id.eq.${uid()})`;
  const sync = async () => {
    const rows = await q(db.from("messages").select("*").or(pair).order("created_at", { ascending: false }).limit(100));
    rows.reverse().forEach(bubble);
    if (rows.some(m => m.recipient_id === uid() && !m.read_at)) { await q(db.from("messages").update({ read_at: new Date().toISOString() }).eq("sender_id", id).is("read_at", null)); refreshBadges(); side.refresh(); }
    return rows.length;
  };
  onLeave(() => { chatListener = null; clearInterval(timer); });
  chatListener = m => { if (m.sender_id === id) sync().catch(console.error); else side.refresh(); };
  const timer = setInterval(() => sync().catch(() => {}), 15000);
  log.append(loading());
  attempt(async () => {
    const [p, blocked] = await Promise.all([q(db.from("directory").select(PERSON).eq("id", id).maybeSingle()), q(db.from("blocks").select("blocked_id").eq("blocked_id", id).eq("blocker_id", uid()))]);
    const isBlocked = blocked.length > 0;
    fill(head, h("a.icon-btn.small-only", { href: "#/messages", "aria-label": t("Back", "ফিরে যান") }, icon("arrow-left")), personRow(p, p?.department || ""), p && menu([
      { icon: "flag", label: t("Report", "রিপোর্ট করুন"), run: () => reportDialog("user", id) },
      { icon: "ban", danger: !isBlocked, label: isBlocked ? t("Unblock", "আনব্লক করুন") : t("Block", "ব্লক করুন"), run: async () => { await attempt(() => toggleBlock(id, isBlocked)); render(); } }]));
    if (!await sync()) fill(log, empty("message-square", t("Start the conversation", "কথা শুরু করুন")));
    if (!p || isBlocked) return fill(foot, h("p.muted", isBlocked ? t("You blocked this person. Unblock them to write.", "আপনি তাঁকে ব্লক করেছেন। লিখতে চাইলে আনব্লক করুন।") : t("This account is no longer active.", "এই অ্যাকাউন্টটি আর সচল নেই।")));
    const text = h("input", { maxlength: 2000, placeholder: t("Write a message", "মেসেজ লিখুন"), "aria-label": t("Write a message", "মেসেজ লিখুন") });
    const send = async row => { const { data, error } = await db.from("messages").insert({ recipient_id: id, ...row }).select().single(); if (error?.code === "42501") throw new Error(t("You can't message this person.", "এই ব্যক্তিকে মেসেজ পাঠানো যাচ্ছে না।")); if (error) throw error; bubble(data); side.refresh(); };
    const file = h("input", { type: "file", hidden: true, accept: IMAGE.types.join(","), onchange: () => { const f = file.files[0]; if (!f) return; const bad = checkFile(f, IMAGE); file.value = ""; if (bad) return toast(bad, true); attempt(async () => send({ image_path: await upload("chat", id, f) })); } });
    fill(foot, h("form.inline-form", { onsubmit: e => { e.preventDefault(); const body = text.value.trim(); if (!body) return; text.value = ""; attempt(() => send({ body })).then(ok => { if (!ok) text.value = body; }); } }, file, iconButton(t("Send photo", "ছবি পাঠান"), "image", { onclick: () => file.click() }), text, iconButton(t("Send", "পাঠান"), "send-horizontal", { type: "submit", class: "solid" })));
    if (matchMedia("(min-width: 900px)").matches) text.focus();
  });
};
let chatListener = null;

/* ---------- Notifications ---------- */
const NOTICE = {
  like: ["heart", () => t("liked your post", "আপনার পোস্টে লাইক দিয়েছেন")], comment: ["message-circle", () => t("commented on your post", "আপনার পোস্টে মন্তব্য করেছেন")],
  note_comment: ["message-circle", () => t("commented on your note", "আপনার নোটে মন্তব্য করেছেন")], follow: ["user-plus", () => t("started following you", "আপনাকে ফলো করেছেন")],
  request: ["calendar-plus", () => t("sent you a request", "আপনাকে একটি অনুরোধ পাঠিয়েছেন")], request_accepted: ["circle-check", () => t("accepted your request", "আপনার অনুরোধ গ্রহণ করেছেন")], request_declined: ["circle-x", () => t("declined your request", "আপনার অনুরোধ গ্রহণ করেননি")],
  upload_approved: ["circle-check", () => t("approved your upload", "আপনার আপলোড অনুমোদন করেছেন")], upload_rejected: ["circle-x", () => t("didn't approve your upload", "আপনার আপলোড অনুমোদন করেননি")],
  complaint_submitted: ["megaphone", () => t("reopened your complaint", "আপনার অভিযোগ আবার খুলেছেন")], complaint_reviewing: ["megaphone", () => t("is reviewing your complaint", "আপনার অভিযোগ দেখছেন")], complaint_resolved: ["megaphone", () => t("marked your complaint resolved", "আপনার অভিযোগ সমাধান হয়েছে বলে জানিয়েছেন")], complaint_rejected: ["megaphone", () => t("closed your complaint", "আপনার অভিযোগ বন্ধ করেছেন")]
};
const CATEGORY = { general: () => t("General", "সাধারণ"), proctor: () => t("Proctor office", "প্রক্টর অফিস"), study: () => t("Study", "পড়াশোনা"), hackathon: () => t("Hackathons", "হ্যাকাথন"), activity: () => t("Activities", "কার্যক্রম") };
pages.notifications = root => {
  let mode = "me"; const box = h("div"), bar = h("div");
  const draw = () => {
    fill(bar, tabs([["me", t("For you", "আপনার জন্য")], ...Object.entries(CATEGORY).map(([k, f]) => [k, f()])], mode, k => { mode = k; draw(); })); fill(box);
    load(box, async () => {
      if (mode === "me") {
        const rows = await q(db.from("notifications").select(`*,actor:directory!actor_id(${PERSON})`).order("created_at", { ascending: false }).limit(100));
        if (rows.some(r => !r.read_at)) q(db.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null)).then(refreshBadges).catch(console.error);
        if (!rows.length) return empty("bell", t("Nothing new", "নতুন কিছু নেই"), t("Likes, comments and requests will show here.", "লাইক, মন্তব্য আর অনুরোধ এখানে দেখাবে।"));
        return [h("div.row.end", button(t("Clear all", "সব মুছুন"), { kind: "quiet small", onclick: () => attempt(() => q(db.from("notifications").delete().eq("user_id", uid()))).then(draw) })),
          h("div.list", rows.map(n => { const [ic, text] = NOTICE[n.kind] || ["bell", () => ""]; return h("a.list-row", { href: n.link?.startsWith("#/") ? n.link : "#/notifications", class: n.read_at ? "" : "unread" }, icon(ic), h("div.grow", h("span", h("strong", personName(n.actor)), " ", text()), n.detail && h("p.one-line", n.detail)), h("time", ago(n.created_at))); }))];
      }
      const rows = await q(db.from("announcements").select("*").eq("category", mode).order("created_at", { ascending: false }).limit(50));
      return rows.length ? h("div.stack", rows.map(a => announcement(a, draw))) : empty("megaphone", t("No announcements here", "এখানে কোনো ঘোষণা নেই"));
    });
    if (mode !== "me") { me.settings.announcements_seen_at = new Date().toISOString(); q(db.from("user_settings").update({ announcements_seen_at: me.settings.announcements_seen_at }).eq("user_id", uid())).then(refreshBadges).catch(console.error); }
  };
  add(root, [pageHead(t("Notifications", "নোটিফিকেশন")), bar, box]); draw();
};
const announcement = (a, after) => h("article.panel", h("div.row.between", h("h2", a.title), isAdmin() && iconButton(t("Delete", "মুছুন"), "trash-2", { onclick: () => removeRow("announcements", a.id, a.title, after) })), a.body && h("p.pre", linkify(a.body)), a.link && h("p", linkify(a.link)), metaLine(CATEGORY[a.category](), a.event_date && t("Event: ", "তারিখ: ") + fmtDate(a.event_date), ago(a.created_at)));

/* ---------- Search ---------- */
pages.search = root => {
  const box = h("div");
  const run = s => {
    if (term(s).length < 2) return fill(box, empty("search", t("Search all of CampusQ", "পুরো CampusQ-এ খুঁজুন"), t("Questions, notes, papers and people.", "প্রশ্ন, নোট, পেপার আর মানুষ।")));
    fill(box); load(box, async () => {
      const w = like(s);
      const [qs, notes, papers, people] = await Promise.all([
        q(db.from("questions").select("id,body,course,semester,exam_type").eq("status", "approved").or(`body.ilike."${w}",course.ilike."${w}",teacher.ilike."${w}"`).limit(8)), q(db.from("notes").select("id,title,course,semester,chapter").eq("status", "approved").or(`title.ilike."${w}",course.ilike."${w}",chapter.ilike."${w}"`).limit(8)),
        q(db.from("papers").select("id,title,domain").eq("status", "approved").or(`title.ilike."${w}",domain.ilike."${w}"`).limit(8)), q(db.from("directory").select(PERSON).or(`full_name.ilike."${w}",student_id.ilike."${w}"`).limit(8))]);
      const sec = (title, rows, fn) => rows.length > 0 && [h("h2", title), h("div.list", rows.map(fn))];
      const out = [sec(t("Questions", "প্রশ্ন"), qs, r => h("a.list-row", { href: "#/question/" + r.id }, icon("file-question-mark"), h("div.grow", h("p.exam.one-line", r.body), metaLine(r.course, r.semester)))),
        sec(t("Notes", "নোট"), notes, r => h("a.list-row", { href: "#/note/" + r.id }, icon("notebook-text"), h("div.grow", h("strong", r.title), metaLine(r.course, r.chapter, r.semester)))),
        sec(t("People", "মানুষ"), people, r => h("div.list-row", personRow(r))), sec(t("Papers", "পেপার"), papers, r => h("a.list-row", { href: "#/research" }, icon("microscope"), h("div.grow", h("strong", r.title), metaLine(r.domain))))].filter(Boolean);
      return out.length ? out : empty("search", t("Nothing found", "কিছু পাওয়া যায়নি"), t("Check the spelling or try a course code.", "বানান দেখুন, অথবা কোর্স কোড দিয়ে খুঁজুন।"));
    });
  };
  const s = searchBox(t("Course code, topic, title or name", "কোর্স কোড, টপিক, শিরোনাম বা নাম"), run);
  add(root, [pageHead(t("Search", "খুঁজুন")), h("div.filters", s), box]); run(""); s.querySelector("input").focus();
};
