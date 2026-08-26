import supabase from "./supabase.js";

// ── State ─────────────────────────────────────────────────────────────────
let currentUser = null;
let currentProfile = null;
let allPosts = [];
let allEvents = [];
let allPartners = [];
let allPollsCache = [];
// ── Init ──────────────────────────────────────────────────────────────────
window.addEventListener("DOMContentLoaded", async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { window.location.href = "index.html"; return; }
    currentUser = session.user;

    const { data: profile } = await supabase.from("profiles").select("role, is_blocked").eq("id", currentUser.id).maybeSingle();
    if (!profile || profile.is_blocked) {
        await supabase.auth.signOut();
        window.location.href = "index.html?blocked=1";
        return;
    }

    await loadProfile();
    initAdminAccess();
    initUI();
    await Promise.all([loadStats(), loadAnnouncements(), loadNotifCount(), loadNotifications()]);
    showSection("home", true);

    // Real-time subscriptions
    supabase.channel("campus_realtime")
        .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${currentUser.id}` }, () => {
            loadNotifCount();
            loadNotifications();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "profiles", filter: `id=eq.${currentUser.id}` }, async () => {
            const { data: profile } = await supabase.from("profiles").select("role, is_blocked").eq("id", currentUser.id).maybeSingle();
            if (!profile || profile.is_blocked) {
                await supabase.auth.signOut();
                window.location.href = "index.html?blocked=1";
                return;
            }
            await loadProfile();
            initAdminAccess();
            loadProfileUI();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "posts" }, () => { if (document.getElementById("sec-posts").classList.contains("active")) loadPosts(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "comments" }, () => { if (document.getElementById("sec-posts").classList.contains("active")) loadPosts(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "likes" }, () => { if (document.getElementById("sec-posts").classList.contains("active")) loadPosts(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "events" }, () => { loadEvents(); })
        .subscribe();
});

function initAdminAccess() {
    const adminLink = document.getElementById("adminLink");
    if (adminLink) {
        adminLink.style.display = currentProfile?.role === "admin" ? "flex" : "none";
    }
}

async function initUI() {
    const name = currentProfile?.full_name || currentProfile?.username || currentUser.email.split("@")[0];
    document.getElementById("welcomeName").textContent = name;
    document.getElementById("topbarAvatar").textContent = name.charAt(0).toUpperCase();

    if (currentProfile?.avatar_url) {
        const img = document.createElement("img");
        img.src = currentProfile.avatar_url;
        document.getElementById("topbarAvatar").textContent = "";
        document.getElementById("topbarAvatar").appendChild(img);
    }

    // GSAP Welcome animation
    gsap.registerPlugin(ScrollTrigger);
    gsap.from("#welcomeBanner", { duration: 0.7, opacity: 0, y: 30, ease: "power3.out" ,clearProps: "all"});
    gsap.from(".stat-card", { duration: 0.5, opacity: 0, y: 20, stagger: 0.1, delay: 0.3, ease: "power2.out", clearProps: "all"  });
    gsap.from(".qa-btn", { duration: 0.4, opacity: 0, scale: 0.9, stagger: 0.08, delay: 0.6, ease: "back.out(1.7)", clearProps: "all" });
      await loadNotifCount();   // <-- yahan add karein, agar nahi hai
    showSection('dashboard')
}

// ── Section Router ────────────────────────────────────────────────────────
window.showSection = function (name, skipAnim) {
    document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    const sec = document.getElementById(`sec-${name}`);
    if (sec) { sec.classList.add("active"); sec.style.opacity = 1; }
    document.querySelector(`[data-section="${name}"]`)?.classList.add("active");
    closeSidebar();

    if (!skipAnim) {
        gsap.from(`#sec-${name} .stat-card, #sec-${name} .post-card, #sec-${name} .event-card, #sec-${name} .partner-card, #sec-${name} .poll-card, #sec-${name} .notif-card, #sec-${name} .stat-card`,
            { duration: 0.4, opacity: 0, y: 20, stagger: 0.07, ease: "power2.out", clearProps: "all" });
    }

    const loaders = {
        posts: loadPosts, events: loadEvents, studypartner: loadPartners,
        polls: loadPolls, notifications: loadNotifications, profile: loadProfileUI
    };
    if (loaders[name]) loaders[name]();
};

// ── Sidebar ───────────────────────────────────────────────────────────────
window.openSidebar = () => { document.getElementById("sidebar").classList.add("open"); document.getElementById("sidebarOverlay").classList.add("open"); };
window.closeSidebar = () => { document.getElementById("sidebar").classList.remove("open"); document.getElementById("sidebarOverlay").classList.remove("open"); };

// ── Toast ─────────────────────────────────────────────────────────────────
function toast(msg, type = "info") {
    const t = document.getElementById("dashToast");
    const icons = { success: "✅", error: "❌", info: "ℹ️", warning: "⚠️" };
    t.textContent = `${icons[type] || "ℹ️"} ${msg}`;
    t.className = `toast ${type} show`;
    setTimeout(() => t.classList.remove("show"), 3200);
}

// ── Modal Helpers ─────────────────────────────────────────────────────────
window.closeModal = (id) => document.getElementById(id).classList.remove("open");
function openModal(id) {
    const m = document.getElementById(id);
    m.classList.add("open");
    gsap.from(`#${id} .modal-box`, { duration: 0.35, scale: 0.85, opacity: 0, ease: "back.out(1.7)" });
}

// ── Load Profile ──────────────────────────────────────────────────────────
async function loadProfile() {
    const { data, error } = await supabase.from("profiles").select("*").eq("id", currentUser.id).maybeSingle();
    if (error) throw error;

    if (!data) {
        const fallbackName = currentUser.user_metadata?.full_name || currentUser.email?.split("@")[0] || "Campus User";
        const { data: createdProfile, error: insertError } = await supabase
            .from("profiles")
            .upsert({
                id: currentUser.id,
                email: currentUser.email,
                username: fallbackName,
                full_name: fallbackName,
                role: currentUser.user_metadata?.role || "student",
                is_blocked: false
            }, { onConflict: "id" })
            .select("*")
            .maybeSingle();

        if (insertError) throw insertError;
        currentProfile = createdProfile;
        return;
    }

    currentProfile = data;
}

// ── Stats ─────────────────────────────────────────────────────────────────
async function loadStats() {
    const [p, e, sp, pol] = await Promise.all([
        supabase.from("posts").select("id", { count: "exact", head: true }),
        supabase.from("events").select("id", { count: "exact", head: true }).gte("event_date", new Date().toISOString().split("T")[0]),
        supabase.from("profiles").select("id", { count: "exact", head: true }).not("subjects", "is", null),
        supabase.from("polls").select("id", { count: "exact", head: true })
    ]);
    animateCounter("statPosts", p.count || 0);
    animateCounter("statEvents", e.count || 0);
    animateCounter("statPartners", sp.count || 0);
    animateCounter("statPolls", pol.count || 0);
}

function animateCounter(id, target) {
    const el = document.getElementById(id);
    gsap.fromTo(el, { textContent: 0 }, {
        textContent: target, duration: 1.2, delay: 0.5, ease: "power1.out",
        snap: { textContent: 1 }
    });
}

// ── Announcements ─────────────────────────────────────────────────────────
async function loadAnnouncements() {
    const { data } = await supabase.from("announcements").select("*").order("created_at", { ascending: false }).limit(5);
    const el = document.getElementById("announcementsList");
    if (!data || data.length === 0) return;
    el.innerHTML = data.map(a => `
    <div class="announcement-card">
      <h4>${a.title}</h4>
      <p>${a.content}</p>
      <div class="ann-date">${new Date(a.created_at).toLocaleDateString()}</div>
    </div>
  `).join("");
}

// ── Notifications Count ───────────────────────────────────────────────────
async function loadNotifCount() {
    const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", currentUser.id).eq("is_read", false);
    const badge = document.getElementById("notifBadge");
    const dot = document.getElementById("notifDot");
    if (count > 0) {
        badge.textContent = count > 99 ? "99+" : count;
        badge.classList.add("visible");
        dot.style.display = "block";
    } else {
        badge.classList.remove("visible");
        dot.style.display = "none";
    }
}

// ═════════════════════════════════════════════════════════════════════════
//  POSTS
// ═════════════════════════════════════════════════════════════════════════
async function loadPosts(searchTerm = "") {
    let q = supabase.from("posts").select("*, profiles(id,username,full_name,avatar_url)").order("created_at", { ascending: false });
    if (searchTerm) q = q.or(`title.ilike.%${searchTerm}%,description.ilike.%${searchTerm}%`);
    const { data: posts } = await q;
    const { data: likes } = await supabase.from("likes").select("*");
    const { data: comments } = await supabase.from("comments").select("*").order("created_at", { ascending: true });
    allPosts = posts || [];
    renderPosts(allPosts, likes || [], comments || []);
}

function renderPosts(posts, likes, comments) {
    const el = document.getElementById("postsList");
    if (!posts.length) { el.innerHTML = '<div class="empty-state"><i class="bx bxs-edit-alt"></i><p>No posts yet. Be the first to post!</p></div>'; return; }
    el.innerHTML = posts.map(post => {
        const isOwner = post.user_id === currentUser.id;
        const postLikes = likes.filter(l => l.post_id === post.id);
        const isLiked = postLikes.some(l => l.user_id === currentUser.id);
        const postCmts = comments.filter(c => c.post_id === post.id);
        const author = post.profiles;
        const authorName = author?.full_name || author?.username || "Unknown";
        const initials = authorName.charAt(0).toUpperCase();
        const avatarHtml = author?.avatar_url
            ? `<img src="${author.avatar_url}" alt="">`
            : initials;

        return `
    <div class="post-card" id="post-${post.id}">
      ${post.image_url ? `<img class="post-card-img" src="${post.image_url}" alt="">` : ""}
      <div class="post-card-body">
        <div class="post-author">
          <div class="post-avatar">${avatarHtml}</div>
          <span class="post-author-name">${authorName}</span>
          <span class="post-date">${timeAgo(post.created_at)}</span>
        </div>
        <div class="post-title">${post.title}</div>
        <div class="post-desc">${post.description || ""}</div>
        <div class="post-actions">
          <button class="action-btn ${isLiked ? "liked" : ""}" onclick="toggleLike(${post.id})">
            <i class='bx ${isLiked ? "bxs" : "bx"}-heart'></i> ${postLikes.length}
          </button>
          <button class="action-btn" onclick="toggleComments(${post.id})">
            <i class='bx bx-comment'></i> ${postCmts.length}
          </button>
          ${isOwner ? `
          <div class="owner-actions">
            <button class="edit-btn" onclick="editPost(${post.id})">Edit</button>
            <button class="del-btn"  onclick="deletePost(${post.id})">Delete</button>
          </div>` : ""}
        </div>
        <div class="comment-section" id="cmts-${post.id}">
          <div id="cmts-list-${post.id}">
${postCmts.map(c => `
  <div class="comment-item" data-comment-id="${c.id}" data-raw-text="${escapeHtmlAttr(c.comment_text)}">
    <span class="comment-text-content"><b>${c.author_name || "User"}:</b> <span class="cmt-body">${c.comment_text}</span></span>
    ${c.user_id === currentUser.id ? `
      <div class="comment-owner-actions">
        <button class="comment-edit" onclick="editComment(${c.id})"><i class='bx bx-edit-alt'></i></button>
        <button class="comment-del" onclick="deleteComment(${c.id},${post.id})">✖</button>
      </div>
    ` : ""}
  </div>
`).join("")}
          </div>
          <div class="comment-input-row">
            <input id="cmt-input-${post.id}" placeholder="Write a comment…">
            <button class="comment-send-btn" onclick="addComment(${post.id})">Send</button>
          </div>
        </div>
      </div>
    </div>`;
    }).join("");

    // GSAP card animation
    gsap.from(".post-card", { duration: 0.4, opacity: 0, y: 20, stagger: 0.07, ease: "power2.out", clearProps: "all" });
}

window.openPostModal = function () {
    document.getElementById("postTitle").value = "";
    document.getElementById("postDesc").value = "";
    document.getElementById("postEditId").value = "";
    document.getElementById("postModalTitle").textContent = "Create Post";
    document.getElementById("postSubmitLabel").textContent = "Post";
    openModal("postModal");
};

window.submitPost = async function () {
    const title = document.getElementById("postTitle").value.trim();
    const desc = document.getElementById("postDesc").value.trim();
    const file = document.getElementById("postImage").files[0];
    const editId = document.getElementById("postEditId").value;

    if (!title) { toast("Title is required.", "error"); return; }
    let imageUrl = null;
    if (file) imageUrl = await uploadImage(file, "posts");

    const payload = { title, description: desc, user_id: currentUser.id, author_name: currentProfile?.full_name || "User" };
    if (imageUrl) payload.image_url = imageUrl;

    if (editId) {
        const { error } = await supabase.from("posts").update(payload).eq("id", editId);
        if (error) { toast(error.message, "error"); return; }
        toast("Post updated!", "success");
    } else {
        const { data: newPost, error } = await supabase.from("posts").insert([payload]).select().single();
        if (error) { toast(error.message, "error"); return; }
        toast("Post published!", "success");
    }
    closeModal("postModal");
    await loadPosts();
};

window.editPost = async function (id) {
    const post = allPosts.find(p => p.id === id);
    if (!post) return;
    document.getElementById("postTitle").value = post.title;
    document.getElementById("postDesc").value = post.description || "";
    document.getElementById("postEditId").value = id;
    document.getElementById("postModalTitle").textContent = "Edit Post";
    document.getElementById("postSubmitLabel").textContent = "Update";
    openModal("postModal");
};

window.deletePost = async function (id) {
    if (!confirm("Delete this post?")) return;
    const { error } = await supabase.from("posts").delete().eq("id", id);
    if (error) { toast(error.message, "error"); return; }
    toast("Post deleted.", "info");
    await loadPosts();
};

window.toggleLike = async function (postId) {
    const { data: existing } = await supabase.from("likes").select("id").eq("post_id", postId).eq("user_id", currentUser.id).maybeSingle();
    if (existing) {
        await supabase.from("likes").delete().eq("id", existing.id);
    } else {
        await supabase.from("likes").insert([{ post_id: postId, user_id: currentUser.id }]);
        // Notify post owner
        const post = allPosts.find(p => p.id === postId);
        if (post && post.user_id !== currentUser.id) {
            await supabase.from("notifications").insert([{ user_id: post.user_id,  type: 'posts',        // section ka naam, showSection() ke liye
  is_read: false, message: `${currentProfile?.full_name || "Someone"} liked your post.` }]);
        }
    }
    await loadPosts();
};

window.toggleComments = function (postId) {
    const box = document.getElementById(`cmts-${postId}`);
    box.classList.toggle("open");
};

window.addComment = async function (postId) {
    const input = document.getElementById(`cmt-input-${postId}`);
    const text = input.value.trim();
    if (!text) return;
    const { error } = await supabase.from("comments").insert([{
        post_id: postId, user_id: currentUser.id,
        comment_text: text, author_name: currentProfile?.full_name || "User"
    }]);
    if (error) { toast(error.message, "error"); return; }
    input.value = "";
    // Notify owner
    const post = allPosts.find(p => p.id === postId);
    if (post && post.user_id !== currentUser.id) {
        await supabase.from("notifications").insert([{ user_id: post.user_id, type: 'posts', is_read: false, message: `${currentProfile?.full_name || "Someone"} commented on your post.` }]);
    }
    await loadPosts();
};
window.editComment = function (commentId) {
    const el = document.querySelector(`[data-comment-id="${commentId}"]`);
    const currentText = el.dataset.rawText;

    el.querySelector('.cmt-body').outerHTML = `
        <span class="cmt-body">
          <input type="text" class="comment-edit-input" value="${currentText}" id="edit-input-${commentId}" />
          <button class="save-edit-btn" onclick="saveCommentEdit(${commentId})">Save</button>
          <button class="cancel-edit-btn" onclick="loadPosts()">Cancel</button>
        </span>
    `;
};

window.saveCommentEdit = async function (commentId) {
    const input = document.getElementById(`edit-input-${commentId}`);
    const newText = input.value.trim();
    if (!newText) return;

    const { error } = await supabase
        .from("comments")
        .update({ comment_text: newText })
        .eq("id", commentId)
        .eq("user_id", currentUser.id);

    if (error) { toast(error.message, "error"); return; }
    await loadPosts();
};
function escapeHtmlAttr(str) {
    return (str || "").replace(/"/g, "&quot;");
}
window.deleteComment = async function (commentId, postId) {
    const confirmed = confirm('Delete this comment?');
    if (!confirmed) return;

    await supabase.from("comments").delete().eq("id", commentId).eq("user_id", currentUser.id);
    await loadPosts();
};

window.searchPosts = function (val) { loadPosts(val); };

// ═════════════════════════════════════════════════════════════════════════
//  EVENTS
// ═════════════════════════════════════════════════════════════════════════
async function loadEvents(searchTerm = "", statusFilter = "") {
    let q = supabase.from("events").select("*, profiles(full_name), event_registrations(id,user_id)").order("event_date", { ascending: true });
    if (searchTerm) q = q.or(`title.ilike.%${searchTerm}%,location.ilike.%${searchTerm}%`);
    if (statusFilter) q = q.eq("status", statusFilter);
    const { data } = await q;
    allEvents = data || [];
    renderEvents(allEvents);
}

function renderEvents(events) {
    const el = document.getElementById("eventsList");
    if (!events.length) { el.innerHTML = '<div class="empty-state"><i class="bx bxs-calendar-event"></i><p>No events found.</p></div>'; return; }
    el.innerHTML = events.map(ev => {
        const regs = ev.event_registrations || [];
        const isReg = regs.some(r => r.user_id === currentUser.id);
        const isOwner = ev.user_id === currentUser.id;
        return `
    <div class="event-card">
      ${ev.image_url ? `<img class="event-card-img" src="${ev.image_url}" alt="">` : `<div class="event-card-img"><i class='bx bxs-calendar-event'></i></div>`}
      <div class="event-card-body">
        <span class="event-status status-${ev.status || "pending"}">${(ev.status || "pending").toUpperCase()}</span>
        <div class="event-title">${ev.title}</div>
        <div class="event-meta">
          <div class="event-meta-item"><i class='bx bx-calendar'></i>${ev.event_date || "TBD"} ${ev.event_time ? "at " + ev.event_time : ""}</div>
          <div class="event-meta-item"><i class='bx bx-map-pin'></i>${ev.location || "TBD"}</div>
          ${ev.description ? `<div class="event-meta-item" style="display:block;color:var(--text-muted);font-size:0.82rem;margin-top:4px">${ev.description}</div>` : ""}
        </div>
        <div class="event-footer">
          <span class="reg-count"><i class='bx bx-user'></i> ${regs.length} registered</span>
          ${ev.status === "approved" || ev.user_id === currentUser.id ? `
            <button class="join-btn ${isReg ? "cancel" : "join"}" onclick="${isReg ? "cancelRegistration" : "joinEvent"}(${ev.id})">
              ${isReg ? "Cancel" : "Join"}
            </button>` : ""}
          ${isOwner ? `<button class="del-btn" onclick="deleteEvent(${ev.id})">Delete</button>` : ""}
        </div>
      </div>
    </div>`;
    }).join("");
    gsap.from(".event-card", { duration: 0.4, opacity: 0, y: 20, stagger: 0.07, ease: "power2.out", clearProps: "all" });
}

window.openEventModal = function () {
    ["evTitle", "evDesc", "evLocation"].forEach(id => document.getElementById(id).value = "");
    ["evDate", "evTime"].forEach(id => document.getElementById(id).value = "");
    document.getElementById("evEditId").value = "";
    document.getElementById("eventModalTitle").textContent = "Create Event";
    document.getElementById("evSubmitLabel").textContent = "Create Event";
    openModal("eventModal");
};

window.submitEvent = async function () {
    const title = document.getElementById("evTitle").value.trim();
    const desc = document.getElementById("evDesc").value.trim();
    const date = document.getElementById("evDate").value;
    const time = document.getElementById("evTime").value;
    const location = document.getElementById("evLocation").value.trim();
    const file = document.getElementById("evImage").files[0];
    if (!title) { toast("Event title is required.", "error"); return; }
    let imageUrl = null;
    if (file) imageUrl = await uploadImage(file, "events");
    const payload = { title, description: desc, event_date: date, event_time: time, location, user_id: currentUser.id, status: "pending" };
    if (imageUrl) payload.image_url = imageUrl;
    const { error } = await supabase.from("events").insert([payload]);
    if (error) { toast(error.message, "error"); return; }
    toast("Event created! Awaiting admin approval.", "success");
    closeModal("eventModal");
    await loadEvents();
};

window.joinEvent = async function (eventId) {
    const { error } = await supabase.from("event_registrations").insert([{ event_id: eventId, user_id: currentUser.id }]);
    if (error) { toast(error.message, "error"); return; }
    // Notify event owner
    const ev = allEvents.find(e => e.id === eventId);
    if (ev && ev.user_id !== currentUser.id) {
        await supabase.from("notifications").insert([{ user_id: ev.user_id, type: 'events', is_read: false, message: `${currentProfile?.full_name || "Someone"} joined your event "${ev.title}".` }]);
    }
    toast("You've registered!", "success");
    await loadEvents();
};

window.cancelRegistration = async function (eventId) {
    await supabase.from("event_registrations").delete().eq("event_id", eventId).eq("user_id", currentUser.id);
    toast("Registration cancelled.", "info");
    await loadEvents();
};

window.deleteEvent = async function (id) {
    if (!confirm("Delete this event?")) return;
    await supabase.from("events").delete().eq("id", id);
    toast("Event deleted.", "info");
    await loadEvents();
};

window.searchEvents = function (val) {
    const filter = document.getElementById("eventStatusFilter").value;
    loadEvents(val, filter);
};
window.filterEvents = function () {
    const filter = document.getElementById("eventStatusFilter").value;
    loadEvents(document.getElementById("eventSearchInput").value.trim(), filter);
};

// ═════════════════════════════════════════════════════════════════════════
//  STUDY PARTNERS
// ═════════════════════════════════════════════════════════════════════════
// ===============================================
// Study Partners — Connect Feature (email + phone)
// ===============================================

let myConnections = []; // sab connection_requests jisme main sender ya receiver hoon

// ===============================================
// STEP 1: Meri saari connections fetch karo (ek baar, page load pe)
// ===============================================
async function fetchMyConnections() {
  const { data, error } = await supabase
    .from('connection_requests')
    .select('*')
    .or(`sender_id.eq.${currentUser.id},receiver_id.eq.${currentUser.id}`);

  if (error) {
    console.error('Fetch connections error:', error);
    myConnections = [];
    return;
  }
  myConnections = data || [];
}
window.searchPartners = function (query) {
    applyPartnerFilters();
};

window.filterPartners = function () {
    applyPartnerFilters();
};

function applyPartnerFilters() {
    const searchQuery = document.getElementById("partnerSearch").value.toLowerCase().trim();
    const subjectFilter = document.getElementById("subjectFilter").value;
    const expFilter = document.getElementById("expFilter").value;

    const filtered = allPartners.filter(p => {
        // Search — naam ya subjects mein match dhoondo
        const name = (p.full_name || p.username || "").toLowerCase();
        const subjects = Array.isArray(p.subjects) ? p.subjects.join(" ") : (p.subjects || "");
        const matchesSearch = !searchQuery || 
            name.includes(searchQuery) || 
            subjects.toLowerCase().includes(searchQuery);

        // Subject dropdown filter
        const subjectList = Array.isArray(p.subjects) ? p.subjects : (p.subjects || "").split(",").map(s => s.trim());
        const matchesSubject = !subjectFilter || subjectList.includes(subjectFilter);

        // Experience dropdown filter
        const matchesExp = !expFilter || p.experience_level === expFilter;

        return matchesSearch && matchesSubject && matchesExp;
    });

    renderPartners(filtered);
}
// ===============================================
// STEP 2: loadPartners() ko update karo — connections bhi saath fetch karo
// ===============================================
async function loadPartners() {
    await fetchMyConnections();   // <-- YE LINE NAYI HAI, sabse pehle chalni chahiye

    const { data } = await supabase.from("profiles").select("*").not("subjects", "is", null).order("created_at", { ascending: false });
    allPartners = data || [];
    renderPartners(allPartners);
}

// ===============================================
// STEP 3: Button/contact HTML decide karne wala function
// ===============================================
function getConnectButtonHtml(partner) {
  const partnerId = partner.id;

  const conn = myConnections.find(c =>
    (c.sender_id === currentUser.id && c.receiver_id === partnerId) ||
    (c.sender_id === partnerId && c.receiver_id === currentUser.id)
  );

  if (!conn) {
    return `<button class="connect-btn" data-action="connect" data-user-id="${partnerId}">
      <i class='bx bx-user-plus'></i> Connect
    </button>`;
  }

  // Situation B: maine request bheji hai, pending hai — ab cancel bhi kar sakte hain
  if (conn.status === 'pending' && conn.sender_id === currentUser.id) {
    return `
      <div class="request-actions">
        <button class="connect-btn pending" disabled>Pending...</button>
        <button class="decline-btn" data-action="disconnect" data-request-id="${conn.id}">
          <i class='bx bx-x'></i> Cancel
        </button>
      </div>`;
  }

  // Situation C: mujhe request mili hai — Accept/Decline pehle jaisa hi
  if (conn.status === 'pending' && conn.receiver_id === currentUser.id) {
    return `
      <div class="request-actions">
        <button class="accept-btn" data-action="accept" data-request-id="${conn.id}">Accept</button>
        <button class="decline-btn" data-action="decline" data-request-id="${conn.id}">Decline</button>
      </div>`;
  }

  // Situation D: accepted — disconnect option
  if (conn.status === 'accepted') {
    const emailLine = partner.email
      ? `<div><i class='bx bx-envelope'></i> ${partner.email}</div>`
      : `<div><i class='bx bx-envelope'></i> Not shared</div>`;

    const phoneLine = partner.phone
      ? `<div><i class='bx bx-phone'></i> ${partner.phone}</div>`
      : '';

    return `
      <div class="contact-box">
        ${emailLine}
        ${phoneLine}
      </div>
      <button class="connect-btn disconnect" data-action="disconnect" data-request-id="${conn.id}">
        <i class='bx bx-x'></i> Disconnect
      </button>`;
  }

  return `<button class="connect-btn" data-action="connect" data-user-id="${partnerId}">Connect</button>`;
}

// ===============================================
// STEP 4: renderPartners() ko update karo — button/contact HTML add karo
// ===============================================
function renderPartners(partners) {
    const el = document.getElementById("partnersList");
    if (!partners.length) { el.innerHTML = '<div class="empty-state"><i class="bx bxs-group"></i><p>No study partners yet. Add your profile!</p></div>'; return; }

    el.innerHTML = partners
      .filter(p => p.id !== currentUser.id)   // apni khud ki profile na dikhao
      .map(p => {
        const subjects = Array.isArray(p.subjects) ? p.subjects : (p.subjects || "").split(",").map(s => s.trim()).filter(Boolean);
        const skills = Array.isArray(p.skills) ? p.skills : (p.skills || "").split(",").map(s => s.trim()).filter(Boolean);
        const initials = (p.full_name || p.username || "U").charAt(0).toUpperCase();

        const connectionHtml = getConnectButtonHtml(p);   // <-- naya

        return `
    <div class="partner-card" data-user-id="${p.id}">
      <div class="partner-header">
        <div class="partner-avatar">${p.avatar_url ? `<img src="${p.avatar_url}" alt="">` : initials}</div>
        <div>
          <div class="partner-name">${p.full_name || p.username || "Anonymous"}</div>
          <div class="partner-exp">${p.experience_level ? p.experience_level.charAt(0).toUpperCase() + p.experience_level.slice(1) : "Not specified"}</div>
        </div>
      </div>
      ${p.bio ? `<div class="partner-bio">${p.bio}</div>` : ""}
      ${subjects.length ? `<div class="tags">${subjects.map(s => `<span class="tag">${s}</span>`).join("")}</div>` : ""}
      ${skills.length ? `<div class="tags">${skills.map(s => `<span class="tag skill">${s}</span>`).join("")}</div>` : ""}
      ${p.availability ? `<div class="partner-avail"><i class='bx bx-time-five'></i>${p.availability}</div>` : ""}
      ${connectionHtml}
    </div>`;
    }).join("");

    gsap.from(".partner-card", { duration: 0.4, opacity: 0, y: 20, stagger: 0.07, ease: "power2.out", clearProps: "all" });

    attachConnectListeners();   // <-- naya, buttons ko clickable banata hai
}

// ===============================================
// STEP 5: Buttons pe click listeners lagao
// ===============================================
function attachConnectListeners() {
  document.querySelectorAll('[data-action="connect"]').forEach(btn => {
    btn.addEventListener('click', () => sendConnectionRequest(btn.dataset.userId));
  });
  document.querySelectorAll('[data-action="accept"]').forEach(btn => {
    btn.addEventListener('click', () => respondToRequest(btn.dataset.requestId, 'accepted'));
  });
  document.querySelectorAll('[data-action="decline"]').forEach(btn => {
    btn.addEventListener('click', () => respondToRequest(btn.dataset.requestId, 'rejected'));
  });
    document.querySelectorAll('[data-action="disconnect"]').forEach(btn => {
    btn.addEventListener('click', () => disconnectPartner(btn.dataset.requestId));
  });
}

// ===============================================
// STEP 6: Connection request bhejo
// ===============================================
async function sendConnectionRequest(receiverId) {
  const { error } = await supabase.from('connection_requests').insert({
    sender_id: currentUser.id,
    receiver_id: receiverId,
    status: 'pending'
  });

  if (error) {
    console.error('Send request error:', error);
    return;
  }

  await supabase.from('notifications').insert({
    user_id: receiverId,
    message: 'Someone wants to connect with you as a study partner',
    type: 'studypartner',
    is_read: false
  });

  await loadPartners();   // refresh, taake button "Pending" ho jaye
}

// ===============================================
// STEP 7: Accept / Decline karo
// ===============================================
async function respondToRequest(requestId, newStatus) {
  const { error } = await supabase
    .from('connection_requests')
    .update({ status: newStatus })
    .eq('id', requestId)
    .eq('receiver_id', currentUser.id); // sirf receiver hi respond kar sake

  if (error) {
    console.error('Respond error:', error);
    return;
  }

  if (newStatus === 'accepted') {
    const conn = myConnections.find(c => c.id === requestId);
    if (conn) {
      await supabase.from('notifications').insert({
        user_id: conn.sender_id,
        type: 'studypartner',
        message: 'Your connection request was accepted!',
        is_read: false
      });
    }
  }

  await loadPartners();
}
async function disconnectPartner(requestId) {
  const confirmed = confirm('Disconnect from this study partner? You can connect again later.');
  if (!confirmed) return;

  const { error } = await supabase
    .from('connection_requests')
    .delete()
    .eq('id', requestId);

  if (error) {
    console.error('Disconnect error:', error);
    return;
  }

  await loadPartners(); // refresh, taake button wapas "Connect" ho jaye
}
// ═════════════════════════════════════════════════════════════════════════
//  POLLS
// ═════════════════════════════════════════════════════════════════════════
async function loadPolls() {
    const { data: polls } = await supabase.from("polls").select("*, poll_options(*, poll_votes(*))").order("created_at", { ascending: false });
        allPollsCache = polls || [];  
    renderPolls(polls || []);
}

function renderPolls(polls) {
    const el = document.getElementById("pollsList");
    if (!polls.length) { el.innerHTML = '<div class="empty-state"><i class="bx bxs-bar-chart-alt-2"></i><p>No polls yet. Create one!</p></div>'; return; }
    el.innerHTML = polls.map(poll => {
        const options = poll.poll_options || [];
        const totalVotes = options.reduce((sum, o) => sum + (o.poll_votes || []).length, 0);
        const userVoted = options.some(o => (o.poll_votes || []).some(v => v.user_id === currentUser.id));
        const isOwner = poll.user_id === currentUser.id;  

       const optionsHtml = options.map(opt => {
    const votes = (opt.poll_votes || []).length;
    const pct = totalVotes === 0 ? 0 : Math.round((votes / totalVotes) * 100);
    const isMyVote = (opt.poll_votes || []).some(v => v.user_id === currentUser.id);
    return `
  <div class="poll-option-row">
    <div class="poll-option-label">
      <span${isMyVote ? ' style="color:#6c63ff;font-weight:600"' : ""}>${opt.option_text}${isMyVote ? " ✓" : ""}</span>
      <span class="poll-pct">${votes} votes (${pct}%)</span>
    </div>
    <div class="poll-bar-wrap"><div class="poll-bar" style="width:${pct}%"></div></div>
    ${isMyVote 
      ? `<div class="vote-actions">
           <button class="vote-btn voted" disabled>Your vote ✓</button>
           <button class="unvote-btn" onclick="removeVote(${poll.id})" title="Remove vote"><i class='bx bx-x'></i></button>
         </div>`
      : `<button class="vote-btn" onclick="vote(${poll.id},${opt.id})">${userVoted ? "Switch to this" : "Vote"}</button>`
    }
  </div>`;
}).join("");

        return `
    <div class="poll-card">
      <div class="poll-header-row">
        <div class="poll-question">${poll.question}</div>
        ${isOwner ? `
          <div class="poll-owner-actions">
            <button onclick="deletePoll(${poll.id})" title="Delete"><i class='bx bx-trash'></i></button>
          </div>
        ` : ""}
      </div>
      ${optionsHtml}
      <div class="poll-footer">
        <span>${totalVotes} total vote${totalVotes !== 1 ? "s" : ""}</span>
        ${userVoted ? '<span style="color:var(--success)">✓ You voted</span>' : ""}
      </div>
    </div>`;
    }).join("");
    gsap.from(".poll-card", { duration: 0.4, opacity: 0, y: 20, stagger: 0.1, ease: "power2.out", clearProps: "all" });
}
window.removeVote = async function (pollId) {
    const confirmed = confirm("Remove your vote from this poll?");
    if (!confirmed) return;

    const { error } = await supabase
        .from("poll_votes")
        .delete()
        .eq("poll_id", pollId)
        .eq("user_id", currentUser.id);

    if (error) {
        toast(error.message, "error");
        return;
    }

    toast("Vote removed.", "success");
    await loadPolls();
};
window.openPollModal = function () {
    document.getElementById("pollQuestion").value = "";
    document.getElementById("pollOptionsWrap").querySelectorAll(".poll-option-input").forEach((el, i) => { if (i > 1) el.remove(); else el.value = ""; });
    openModal("pollModal");
};

window.addPollOption = function () {
    const wrap = document.getElementById("pollOptionsWrap").querySelector(".form-group");
    const inp = document.createElement("input");
    inp.type = "text"; inp.className = "poll-option-input mt-8";
    inp.placeholder = `Option ${wrap.querySelectorAll(".poll-option-input").length + 1}`;
    wrap.appendChild(inp);
};

window.submitPoll = async function () {
    const question = document.getElementById("pollQuestion").value.trim();
    if (!question) { toast("Enter a poll question.", "error"); return; }
    const optEls = document.querySelectorAll(".poll-option-input");
    const options = Array.from(optEls).map(el => el.value.trim()).filter(Boolean);
    if (options.length < 2) { toast("Add at least 2 options.", "error"); return; }

    const { data: poll, error } = await supabase.from("polls").insert([{ question, user_id: currentUser.id }]).select().single();
    if (error) { toast(error.message, "error"); return; }
    await supabase.from("poll_options").insert(options.map(opt => ({ poll_id: poll.id, option_text: opt })));
    toast("Poll created!", "success");
    closeModal("pollModal");
    await loadPolls();
};
window.deletePoll = async function (pollId) {
    const confirmed = confirm("Delete this poll? This cannot be undone.");
    if (!confirmed) return;

    const { error } = await supabase
        .from("polls")
        .delete()
        .eq("id", pollId)
        .eq("user_id", currentUser.id);

    if (error) { toast(error.message, "error"); return; }

    toast("Poll deleted.", "success");
    await loadPolls();
};
window.vote = async function (pollId, optionId) {
    // Step 1: pata karo — is poll pe pehle se vote hai kya?
    const poll = allPollsCache.find(p => p.id === pollId);
    let existingVoteOptionId = null;

    poll.poll_options.forEach(opt => {
        if ((opt.poll_votes || []).some(v => v.user_id === currentUser.id)) {
            existingVoteOptionId = opt.id;
        }
    });

    // agar isi option pe pehle se vote hai, to dobara kuch mat karo
    if (existingVoteOptionId === optionId) return;

    if (existingVoteOptionId) {
        // ===== PURANA VOTE DELETE KARO =====
        const { error: deleteError } = await supabase
            .from("poll_votes")
            .delete()
            .eq("poll_id", pollId)
            .eq("user_id", currentUser.id);

        if (deleteError) {
            toast(deleteError.message, "error");
            return;
        }
    }

    // ===== NAYA VOTE INSERT KARO =====
    const { error } = await supabase
        .from("poll_votes")
        .insert([{ poll_id: pollId, option_id: optionId, user_id: currentUser.id }]);

    if (error) {
        toast("Something went wrong.", "error");
        return;
    }

    toast(existingVoteOptionId ? "Vote changed!" : "Vote cast!", "success");
    await loadPolls();
};

// ═════════════════════════════════════════════════════════════════════════
//  NOTIFICATIONS
// ═════════════════════════════════════════════════════════════════════════
async function loadNotifications() {
    const { data } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", currentUser.id)
        .eq("is_read", false)              // ← sirf unread wale
        .order("created_at", { ascending: false });

    const el = document.getElementById("notificationsList");

    if (!data || !data.length) {
        el.innerHTML = '<div class="empty-state"><i class="bx bx-bell-off"></i><p>No notifications.</p></div>';
        return;
    }

    el.innerHTML = data.map(n => `
    <div class="notif-card unread" data-notif-id="${n.id}">
      <div class="notif-icon"><i class='bx bx-bell'></i></div>
      <div class="notif-text">
        <div class="notif-msg">${n.message}</div>
        <div class="notif-time">${timeAgo(n.created_at)}</div>
      </div>
      <div class="notif-actions">
        <button class="notif-btn mark-btn" onclick="markRead(${n.id})" title="Mark as read">
          <i class='bx bx-check'></i>
        </button>
        ${n.type ? `
          <button class="notif-btn goto-btn" onclick="goToNotification(${n.id}, '${n.type}')" title="View">
            <i class='bx bx-right-arrow-alt'></i>
          </button>
        ` : ""}
      </div>
    </div>
  `).join("");

    gsap.from(".notif-card", { duration: 0.3, opacity: 0, x: -20, stagger: 0.05, ease: "power2.out", clearProps: "all" });
}

window.markRead = async function (id) {
    await supabase.from("notifications").update({ is_read: true }).eq("id", id);
    
    // card ko turant animate kar ke hata do (list refresh se pehle hi)
    const card = document.querySelector(`[data-notif-id="${id}"]`);
    if (card) {
        gsap.to(card, {
            opacity: 0, x: -20, height: 0, marginBottom: 0, padding: 0,
            duration: 0.25,
            onComplete: () => card.remove()
        });
    }

    await loadNotifCount();   // agar bell ke paas count badge hai to update ho
};

window.goToNotification = async function (id, type) {
    // pehle read mark karo
    await supabase.from("notifications").update({ is_read: true }).eq("id", id);
    
    // phir related section pe le jao
    showSection(type);
};
window.markAllRead = async function () {
    await supabase.from("notifications").update({ is_read: true }).eq("user_id", currentUser.id).eq("is_read", false);
    toast("All marked as read.", "success");
    await loadNotifications();   // ab list khali dikhegi
    await loadNotifCount();
};

// ═════════════════════════════════════════════════════════════════════════
//  PROFILE
// ═════════════════════════════════════════════════════════════════════════
async function loadProfileUI() {
    const p = currentProfile;
    if (!p) return;
    document.getElementById("profileName").textContent = p.full_name || p.username || "User";
    document.getElementById("profileEmail").textContent = p.email || currentUser.email;
    document.getElementById("profileRole").textContent = p.role === "admin" ? "Admin" : "Student";
    if (p.avatar_url) document.getElementById("profileAvatar").src = p.avatar_url;
    document.getElementById("editFullName").value = p.full_name || "";
    document.getElementById("editBio").value = p.bio || "";
    document.getElementById("editSubjects").value = Array.isArray(p.subjects) ? p.subjects.join(", ") : (p.subjects || "");
    document.getElementById("editSkills").value = Array.isArray(p.skills) ? p.skills.join(", ") : (p.skills || "");
    document.getElementById("editExp").value = p.experience_level || "";
    document.getElementById("editAvailability").value = p.availability || "";
}

window.saveProfile = async function () {
    const subjects = document.getElementById("editSubjects").value.split(",").map(s => s.trim()).filter(Boolean);
    const skills = document.getElementById("editSkills").value.split(",").map(s => s.trim()).filter(Boolean);
    const { error } = await supabase.from("profiles").update({
        full_name: document.getElementById("editFullName").value.trim(),
        bio: document.getElementById("editBio").value.trim(),
        subjects, skills,
        experience_level: document.getElementById("editExp").value,
        availability: document.getElementById("editAvailability").value.trim()
    }).eq("id", currentUser.id);
    if (error) { toast(error.message, "error"); return; }
    toast("Profile saved!", "success");
    await loadProfile();
    loadProfileUI();
};

window.uploadAvatar = async function (e) {
    const file = e.target.files[0];
    if (!file) return;

    try {
        const avatarUrl = await uploadImage(file, "avatars");
        const { error } = await supabase.from("profiles").update({ avatar_url: avatarUrl }).eq("id", currentUser.id);
        if (error) { toast(error.message, "error"); return; }
        document.getElementById("profileAvatar").src = avatarUrl;
        toast("Profile photo updated!", "success");
        await loadProfile();
    } catch (err) {
        toast(err.message || "Avatar upload failed.", "error");
    }
};

// ═════════════════════════════════════════════════════════════════════════
//  MISC HELPERS
// ═════════════════════════════════════════════════════════════════════════
function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
    });
}

async function uploadImage(file, folder) {
    const path = `${folder}/${Date.now()}_${file.name}`;
    try {
        const { error } = await supabase.storage.from("campusconnect").upload(path, file, { upsert: false });
        if (error) throw error;
        const { data } = supabase.storage.from("campusconnect").getPublicUrl(path);
        return data?.publicUrl || await fileToDataUrl(file);
    } catch (error) {
        const localPreview = await fileToDataUrl(file);
        console.warn("Supabase storage upload failed, using local preview:", error);
        toast("Storage bucket/policy is not configured yet. Local preview is being used.", "warning");
        return localPreview;
    }
}

function timeAgo(dateStr) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days < 7) return `${days}d ago`;
    return new Date(dateStr).toLocaleDateString();
}

window.handleGlobalSearch = function (val) {
    const active = document.querySelector(".section.active");
    if (!active) return;
    const id = active.id;
    if (id === "sec-posts") loadPosts(val);
    else if (id === "sec-events") loadEvents(val);
    else if (id === "sec-studypartner") window.searchPartners(val);
};

window.logout = async function () {
    await supabase.auth.signOut();
    window.location.href = "index.html";
};
