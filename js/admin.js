import supabase from "./supabase.js";

let adminUser = null;
let allUsersData = [];
let allPostsData = [];
let allEventsData = [];

// ── Guard: admin only ──────────────────────────────────────────────────────
window.addEventListener("DOMContentLoaded", async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { window.location.href = "index.html"; return; }
    adminUser = session.user;

    const { data: profile } = await supabase.from("profiles").select("role, full_name, is_blocked").eq("id", adminUser.id).maybeSingle();
    if (!profile || profile?.is_blocked) {
        alert("Your account has been blocked or profile is missing.");
        await supabase.auth.signOut();
        window.location.href = "index.html";
        return;
    }
    if (profile?.role !== "admin") {
        alert("Access denied. Admins only.");
        window.location.href = "dashboard.html";
        return;
    }

    document.getElementById("adminUserTag").textContent = `👤 ${profile.full_name || adminUser.email}`;

    // GSAP entrance
    gsap.from(".admin-stat", { duration: 0.5, opacity: 0, y: 20, stagger: 0.1, ease: "power2.out" });

    await Promise.all([loadStats(), loadRecentActivity(), loadUsers(), loadAdminPosts(), loadAdminEvents(), loadAnnouncements()]);

    supabase.channel("admin_realtime")
        .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => loadUsers())
        .on("postgres_changes", { event: "*", schema: "public", table: "posts" }, () => loadAdminPosts())
        .on("postgres_changes", { event: "*", schema: "public", table: "events" }, () => loadAdminEvents())
        .on("postgres_changes", { event: "*", schema: "public", table: "announcements" }, () => loadAnnouncements())
        .subscribe();
});

// ── Mobile Sidebar ────────────────────────────────────────────────────────
window.toggleAdminSidebar = function () {
    const sb = document.getElementById("adminSidebar");
    const ov = document.getElementById("adminSidebarOverlay");
    if (sb) sb.classList.toggle("open");
    if (ov) ov.classList.toggle("open");
};

// ── Tab Switch ────────────────────────────────────────────────────────────
window.switchTab = function (name) {
    document.querySelectorAll(".admin-tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".admin-nav-item").forEach(n => n.classList.remove("active"));
    document.getElementById(`tab-${name}`).classList.add("active");
    document.querySelector(`[data-tab="${name}"]`).classList.add("active");
    document.getElementById("tabTitle").textContent = name.charAt(0).toUpperCase() + name.slice(1);

    gsap.from(`#tab-${name} .admin-stat, #tab-${name} .admin-card, #tab-${name} tr`, {
        duration: 0.3, opacity: 0, y: 15, stagger: 0.05, ease: "power2.out"
    });

    const loaders = { users: loadUsers, posts: loadAdminPosts, events: loadAdminEvents, announce: loadAnnouncements };
    if (loaders[name]) loaders[name]();
};

// ── Toast ─────────────────────────────────────────────────────────────────
function toast(msg, type = "info") {
    const t = document.getElementById("adminToast");
    t.textContent = msg;
    t.className = `toast ${type} show`;
    setTimeout(() => t.classList.remove("show"), 3000);
}

// ── Stats ─────────────────────────────────────────────────────────────────
async function getTableCount(tableName) {
    try {
        const { count } = await supabase.from(tableName).select("id", { count: "exact", head: true });
        return count || 0;
    } catch (error) {
        return 0;
    }
}

async function loadStats() {
    const [u, p, e, pol, reports] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("posts").select("id", { count: "exact", head: true }),
        supabase.from("events").select("id", { count: "exact", head: true }),
        supabase.from("polls").select("id", { count: "exact", head: true }),
        getTableCount("reports")
    ]);
    animNum("as-users", u.count || 0);
    animNum("as-posts", p.count || 0);
    animNum("as-events", e.count || 0);
    animNum("as-polls", pol.count || 0);
    const reportEl = document.getElementById("as-reports");
    if (reportEl) animNum("as-reports", reports || 0);
}

function animNum(id, target) {
    const el = document.getElementById(id);
    gsap.fromTo(el, { textContent: 0 }, { textContent: target, duration: 1.2, delay: 0.3, ease: "power1.out", snap: { textContent: 1 } });
}

// ── Recent Activity ───────────────────────────────────────────────────────
async function loadRecentActivity() {
    const [{ data: posts }, { data: events }, { data: users }] = await Promise.all([
        supabase.from("posts").select("title,created_at").order("created_at", { ascending: false }).limit(3),
        supabase.from("events").select("title,created_at").order("created_at", { ascending: false }).limit(3),
        supabase.from("profiles").select("full_name,username,created_at").order("created_at", { ascending: false }).limit(3)
    ]);
    const items = [
        ...(posts || []).map(p => ({ icon: "bxs-edit-alt", text: `New post: "${p.title}"`, time: p.created_at })),
        ...(events || []).map(e => ({ icon: "bxs-calendar-event", text: `New event: "${e.title}"`, time: e.created_at })),
        ...(users || []).map(u => ({ icon: "bxs-user-plus", text: `New user joined: ${u.full_name || u.username}`, time: u.created_at }))
    ].sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 8);

    const el = document.getElementById("recentActivity");
    if (!items.length) { el.innerHTML = '<p class="muted">No recent activity.</p>'; return; }
    el.innerHTML = items.map(i => `
    <div class="activity-item">
      <i class='bx ${i.icon}'></i>
      <span>${i.text}</span>
      <span style="margin-left:auto;font-size:0.75rem;color:rgba(255,255,255,0.2)">${timeAgo(i.time)}</span>
    </div>`).join("");
}

// ── Users ─────────────────────────────────────────────────────────────────
let currentUsersSearch = "";
async function loadUsers(search) {
    currentUsersSearch = search !== undefined ? search : currentUsersSearch;
    let q = supabase.from("profiles").select("*").order("created_at", { ascending: false });
    if (currentUsersSearch) q = q.or(`full_name.ilike.%${currentUsersSearch}%,email.ilike.%${currentUsersSearch}%,username.ilike.%${currentUsersSearch}%`);
    const { data } = await q;
    allUsersData = data || [];
    renderUsers(allUsersData);
}

function renderUsers(users) {
    const tbody = document.getElementById("usersBody");
    if (!users.length) { tbody.innerHTML = '<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">No users found.</td></tr>'; return; }
    tbody.innerHTML = users.map(u => {
        const isAdmin = u.role === "admin";
        const isBlocked = Boolean(u.is_blocked);
        const actionCell = isAdmin
            ? "<span class='muted'>–</span>"
            : isBlocked
                ? "<button class='tbl-btn unblock' onclick=\"unblockUser('" + u.id + "')\">Unblock</button>"
                : "<button class='tbl-btn block' onclick=\"blockUser('" + u.id + "')\">Block</button>";

        return `
        <tr>
          <td><b>${u.full_name || u.username || "–"}</b></td>
          <td>${u.email || "–"}</td>
          <td><span class="badge-role badge-${u.role === "admin" ? "admin" : "user"}">${u.role || "user"}</span></td>
          <td><span class="badge-status badge-${isBlocked ? "blocked" : "active"}">${isBlocked ? "Blocked" : "Active"}</span></td>
          <td>${actionCell}</td>
        </tr>`;
    }).join("");
}

window.blockUser = async function (id) {
    if (!confirm("Block this user?")) return;
    console.log("[blockUser] Attempting to block user:", id);
    const { error } = await supabase.from("profiles").update({ is_blocked: true }).eq("id", id);
    console.log("[blockUser] Error:", error);
    if (error) {
        console.error("[blockUser] Error details:", error.message, error.code, error);
        toast(error.message || "Could not block user. Check RLS policies.", "error");
        return;
    }
    toast("User blocked.", "info");
    allUsersData = allUsersData.map(u => String(u.id) === String(id) ? { ...u, is_blocked: true } : u);
    renderUsers(allUsersData);
};
window.unblockUser = async function (id) {
    console.log("[unblockUser] Attempting to unblock user:", id);
    const { error } = await supabase.from("profiles").update({ is_blocked: false }).eq("id", id);
    console.log("[unblockUser] Error:", error);
    if (error) {
        console.error("[unblockUser] Error details:", error.message, error.code, error);
        toast(error.message || "Could not unblock user. Check RLS policies.", "error");
        return;
    }
    toast("User unblocked.", "success");
    allUsersData = allUsersData.map(u => String(u.id) === String(id) ? { ...u, is_blocked: false } : u);
    renderUsers(allUsersData);
};
window.searchUsers = function (v) { loadUsers(v); };

// ── Posts ─────────────────────────────────────────────────────────────────
let currentPostsSearch = "";
async function loadAdminPosts(search) {
    currentPostsSearch = search !== undefined ? search : currentPostsSearch;
    let q = supabase.from("posts").select("*, profiles(full_name, username)").order("created_at", { ascending: false });
    if (currentPostsSearch) q = q.ilike("title", `%${currentPostsSearch}%`);
    const { data } = await q;
    allPostsData = data || [];
    renderAdminPosts(allPostsData);
}

function renderAdminPosts(posts) {
    const tbody = document.getElementById("postsBody");
    if (!posts.length) { tbody.innerHTML = '<tr><td colspan="4" class="muted" style="text-align:center;padding:24px">No posts.</td></tr>'; return; }
    tbody.innerHTML = posts.map(p => `
    <tr>
      <td><b>${p.title}</b></td>
      <td>${p.profiles?.full_name || p.profiles?.username || p.author_name || "–"}</td>
      <td>${new Date(p.created_at).toLocaleDateString()}</td>
      <td><button class="tbl-btn delete" onclick="adminDeletePost('${p.id}')">Delete</button></td>
    </tr>`).join("");
}

window.adminDeletePost = async function (id) {
    if (!confirm("Delete this post?")) return;
    await supabase.from("posts").delete().eq("id", id);
    toast("Post deleted.", "info");
    await loadAdminPosts();
};
window.searchAdminPosts = function (v) { loadAdminPosts(v); };

// ── Events ────────────────────────────────────────────────────────────────
async function loadAdminEvents() {
    const { data } = await supabase.from("events").select("*").order("created_at", { ascending: false });
    allEventsData = data || [];
    renderAdminEvents(allEventsData);
}

function renderAdminEvents(events) {
    const tbody = document.getElementById("eventsBody");
    if (!events.length) { tbody.innerHTML = '<tr><td colspan="4" class="muted" style="text-align:center;padding:24px">No events.</td></tr>'; return; }
    tbody.innerHTML = events.map(e => {
        const status = (e.status || "pending").toLowerCase();
        const actionCell = status === "pending"
            ? `
                <button class="tbl-btn approve" onclick="approveEvent('${e.id}')">Approve</button>
                <button class="tbl-btn reject" onclick="rejectEvent('${e.id}')">Reject</button>
                <button class="tbl-btn delete" onclick="adminDeleteEvent('${e.id}')">Delete</button>
            `
            : status === "approved"
                ? `<span class='muted'>Approved</span><button class='tbl-btn delete' onclick="adminDeleteEvent('${e.id}')">Delete</button>`
                : `<span class='muted'>Rejected</span><button class='tbl-btn delete' onclick="adminDeleteEvent('${e.id}')">Delete</button>`;

        return `
        <tr>
          <td><b>${e.title}</b></td>
          <td>${e.event_date || "–"}</td>
          <td><span class="badge-status badge-${status}">${status.toUpperCase()}</span></td>
          <td>${actionCell}</td>
        </tr>`;
    }).join("");
}

window.approveEvent = async function (id) {
    console.log("[approveEvent] Attempting to approve event:", id);
    const { error } = await supabase.from("events").update({ status: "approved" }).eq("id", id);
    console.log("[approveEvent] Error:", error);
    if (error) {
        console.error("[approveEvent] Error details:", error.message, error.code, error);
        toast(error.message || "Could not approve event. Check RLS policies.", "error");
        return;
    }
    const ev = allEventsData.find(e => String(e.id) === String(id));
    if (ev && ev.user_id) {
        await supabase.from("notifications").insert([{ user_id: ev.user_id, message: `Your event "${ev.title}" has been approved!` }]);
    }
    toast("Event approved!", "success");
    allEventsData = allEventsData.map(e => String(e.id) === String(id) ? { ...e, status: "approved" } : e);
    renderAdminEvents(allEventsData);
    await loadAdminEvents();
};
window.rejectEvent = async function (id) {
    console.log("[rejectEvent] Attempting to reject event:", id);
    const { error } = await supabase.from("events").update({ status: "rejected" }).eq("id", id);
    console.log("[rejectEvent] Error:", error);
    if (error) {
        console.error("[rejectEvent] Error details:", error.message, error.code, error);
        toast(error.message || "Could not reject event. Check RLS policies.", "error");
        return;
    }
    const ev = allEventsData.find(e => String(e.id) === String(id));
    if (ev && ev.user_id) {
        await supabase.from("notifications").insert([{ user_id: ev.user_id, message: `Your event "${ev.title}" was rejected by admin.` }]);
    }
    toast("Event rejected.", "info");
    allEventsData = allEventsData.map(e => String(e.id) === String(id) ? { ...e, status: "rejected" } : e);
    renderAdminEvents(allEventsData);
    await loadAdminEvents();
};
window.adminDeleteEvent = async function (id) {
    if (!confirm("Delete this event?")) return;
    console.log("[adminDeleteEvent] Attempting to delete event:", id);
    const { error } = await supabase.from("events").delete().eq("id", id);
    console.log("[adminDeleteEvent] Response:", { error });
    if (error) {
        console.error("[adminDeleteEvent] Error details:", error.message, error.code, error);
        toast(error.message || "Could not delete event. Check RLS policies.", "error");
        return;
    }
    toast("Event deleted.", "info");
    allEventsData = allEventsData.filter(e => String(e.id) !== String(id));
    renderAdminEvents(allEventsData);
    await loadAdminEvents();
};

// ── Announcements ─────────────────────────────────────────────────────────
async function loadAnnouncements() {
    const { data } = await supabase.from("announcements").select("*").order("created_at", { ascending: false });
    const el = document.getElementById("announcementsList");
    if (!data || !data.length) { el.innerHTML = '<p class="muted">No announcements yet.</p>'; return; }
    el.innerHTML = data.map(a => `
    <div class="ann-item">
      <h4>${a.title}</h4>
      <p>${a.content}</p>
      <div class="ann-meta">${new Date(a.created_at).toLocaleString()}</div>
    </div>`).join("");
}

window.postAnnouncement = async function () {
    const title = document.getElementById("annTitle").value.trim();
    const content = document.getElementById("annContent").value.trim();
    if (!title || !content) { toast("Fill in both title and content.", "error"); return; }

    const { error } = await supabase.from("announcements").insert([{ title, content, admin_id: adminUser.id }]);
    if (error) { toast(error.message, "error"); return; }

    // Notify all users
    const { data: users } = await supabase.from("profiles").select("id").eq("role", "user");
    if (users?.length) {
        await supabase.from("notifications").insert(users.map(u => ({ user_id: u.id, message: `📢 Admin announcement: "${title}"` })));
    }

    toast("Announcement posted!", "success");
    document.getElementById("annTitle").value = "";
    document.getElementById("annContent").value = "";
    await loadAnnouncements();
};

// ── Helpers ───────────────────────────────────────────────────────────────
function timeAgo(dateStr) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    if (hours < 24) return `${hours}h ago`;
    return `${days}d ago`;
}

window.adminLogout = async function () {
    await supabase.auth.signOut();
    window.location.href = "index.html";
};
