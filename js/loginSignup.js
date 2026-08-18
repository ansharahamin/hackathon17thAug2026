import supabase from "./supabase.js";

// ── GSAP Entrance Animation ───────────────────────────────────────────────
if (window.gsap) {
    gsap.from("#authWrapper", { duration: 0.8, opacity: 0, y: 40, ease: "power3.out" });
    gsap.from("#brandLogo", { duration: 0.6, opacity: 0, scale: 0.5, delay: 0.3, ease: "back.out(1.7)" });
    gsap.from("#brandName", { duration: 0.5, opacity: 0, x: -30, delay: 0.5, ease: "power2.out" });

    // Typewriter effect on tagline
    const tagline = document.getElementById("brandTagline");
    if (tagline) {
        const textToType = tagline.textContent;
        tagline.textContent = "";
        gsap.set(tagline, { opacity: 1, x: 0 }); // Prevents it being hidden
        let charIndex = 0;
        setTimeout(() => {
            const typingInterval = setInterval(() => {
                if (charIndex < textToType.length) {
                    tagline.textContent += textToType.charAt(charIndex);
                    charIndex++;
                } else {
                    clearInterval(typingInterval);
                }
            }, 35);
        }, 800);
    }

    gsap.from(".feature-item", { duration: 0.4, opacity: 0, x: -20, stagger: 0.1, delay: 0.7, ease: "power2.out" });
    gsap.from("#togglePrompt", { duration: 0.5, opacity: 0, y: 20, delay: 1.1, ease: "power2.out" });
    gsap.from(".form-header", { duration: 0.6, opacity: 0, y: 20, delay: 0.4, ease: "power2.out" });
    gsap.from(".input-group", { duration: 0.4, opacity: 0, y: 15, stagger: 0.1, delay: 0.6, ease: "power2.out" });
}

// ── Toggle Between Login / Register ──────────────────────────────────────
let isLogin = true;

function showLogin() {
    isLogin = true;
    document.getElementById("loginCard").classList.remove("hidden");
    document.getElementById("registerCard").classList.add("hidden");
    document.getElementById("toggleText").textContent = "Don't have an account?";
    document.getElementById("toggleBtn").textContent = "Sign Up";
    gsap.from(".input-group", { duration: 0.3, opacity: 0, y: 10, stagger: 0.07, ease: "power2.out" });
}

function showRegister() {
    isLogin = false;
    document.getElementById("loginCard").classList.add("hidden");
    document.getElementById("registerCard").classList.remove("hidden");
    document.getElementById("toggleText").textContent = "Already have an account?";
    document.getElementById("toggleBtn").textContent = "Sign In";
    gsap.from(".input-group", { duration: 0.3, opacity: 0, y: 10, stagger: 0.07, ease: "power2.out" });
}

document.getElementById("toggleBtn").addEventListener("click", () => {
    isLogin ? showRegister() : showLogin();
});
document.getElementById("mobileToRegister")?.addEventListener("click", showRegister);
document.getElementById("mobileToLogin")?.addEventListener("click", showLogin);

// ── Password Toggle ───────────────────────────────────────────────────────
function setupEye(toggleId, inputId) {
    document.getElementById(toggleId)?.addEventListener("click", () => {
        const inp = document.getElementById(inputId);
        const icon = document.getElementById(toggleId);
        if (inp.type === "password") {
            inp.type = "text";
            icon.classList.replace("bx-hide", "bx-show");
        } else {
            inp.type = "password";
            icon.classList.replace("bx-show", "bx-hide");
        }
    });
}
setupEye("toggleLoginPwd", "L-password");
setupEye("toggleRegPwd", "S-password");

// ── Toast Helper ──────────────────────────────────────────────────────────
function showToast(msg, type = "info") {
    const toast = document.getElementById("authToast");
    const icons = { success: "✅", error: "❌", info: "ℹ️" };
    toast.textContent = `${icons[type]} ${msg}`;
    toast.className = `toast ${type} show`;
    setTimeout(() => toast.classList.remove("show"), 3500);
}

async function ensureProfileForUser(user, fallbackName = "", role = "student") {
    if (!user?.id) return null;

    const fallbackUserName = (fallbackName || user.email?.split("@")[0] || "Campus User").trim();
    const resolvedRole = role === "admin" ? "admin" : "student";

    const { data: existingProfile, error: selectError } = await supabase
        .from("profiles")
        .select("id, email, username, full_name, role, is_blocked")
        .eq("id", user.id)
        .maybeSingle();

    if (selectError) throw selectError;

    if (existingProfile) {
        const updates = {};
        if (!existingProfile.email && user.email) updates.email = user.email;
        if (!existingProfile.username && fallbackUserName) updates.username = fallbackUserName;
        if (!existingProfile.full_name && fallbackUserName) updates.full_name = fallbackUserName;
        if (!existingProfile.role) updates.role = resolvedRole;
        if (typeof existingProfile.is_blocked !== "boolean") updates.is_blocked = false;

        if (Object.keys(updates).length > 0) {
            const { data: updatedProfile, error: updateError } = await supabase
                .from("profiles")
                .update(updates)
                .eq("id", user.id)
                .select("id, email, username, full_name, role, is_blocked")
                .maybeSingle();

            if (updateError) throw updateError;
            return updatedProfile || existingProfile;
        }

        return existingProfile;
    }

    const { data: createdProfile, error: insertError } = await supabase
        .from("profiles")
        .insert([
            {
                id: user.id,
                email: user.email,
                username: fallbackUserName,
                full_name: fallbackUserName,
                role: resolvedRole,
                is_blocked: false
            }
        ])
        .select("id, email, username, full_name, role, is_blocked")
        .maybeSingle();

    if (insertError) throw insertError;
    return createdProfile || {
        id: user.id,
        email: user.email,
        username: fallbackUserName,
        full_name: fallbackUserName,
        role: resolvedRole,
        is_blocked: false
    };
}

// ── Registration ──────────────────────────────────────────────────────────
document.getElementById("register-btn").addEventListener("click", async (e) => {
    e.preventDefault();
    const btn = e.currentTarget;
    const userName = document.getElementById("S-userName").value.trim();
    const email = document.getElementById("S-Email").value.trim();
    const password = document.getElementById("S-password").value;
    const role = document.getElementById("S-role").value;

    if (!userName || !email || !password) {
        showToast("Please fill all fields.", "error"); return;
    }
    if (password.length < 6) {
        showToast("Password must be at least 6 characters.", "error"); return;
    }

    btn.innerHTML = '<span>Creating account…</span>';
    btn.disabled = true;

    try {
        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: { data: { first_name: userName, role } }
        });

        if (error) { showToast(error.message, "error"); return; }

        if (data?.user) {
            await ensureProfileForUser(data.user, userName, role);
        }

        showToast("Account created! Redirecting…", "success");
        setTimeout(() => { window.location.href = "dashboard.html"; }, 1500);
    } catch (err) {
        showToast(err.message || "Signup failed.", "error");
    } finally {
        btn.innerHTML = '<span>Create Account</span><i class="bx bx-right-arrow-alt"></i>';
        btn.disabled = false;
    }
});

// ── Login ─────────────────────────────────────────────────────────────────
document.getElementById("login-btn").addEventListener("click", async (e) => {
    e.preventDefault();
    const btn = e.currentTarget;
    const email = document.getElementById("L-email").value.trim();
    const password = document.getElementById("L-password").value;

    if (!email || !password) {
        showToast("Please enter email and password.", "error"); return;
    }

    btn.innerHTML = '<span>Signing in…</span>';
    btn.disabled = true;

    try {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) { showToast(error.message, "error"); return; }

        let profile = await supabase
            .from("profiles")
            .select("id, is_blocked, role, full_name, username")
            .eq("id", data.user.id)
            .maybeSingle();

        if (profile.error) {
            throw profile.error;
        }

        if (!profile.data) {
            const createdProfile = await ensureProfileForUser(data.user, data.user.email?.split("@")[0] || "Campus User", "student");
            profile = { data: createdProfile };
        } else {
            profile = { data: profile.data };
        }

        if (profile.data?.is_blocked) {
            await supabase.auth.signOut();
            showToast("Your account has been blocked. Contact admin.", "error"); return;
        }

        showToast("Welcome back! Redirecting…", "success");
        setTimeout(() => {
            window.location.href = profile.data?.role === "admin" ? "admin.html" : "dashboard.html";
        }, 1200);
    } catch (err) {
        showToast(err.message || "Login failed.", "error");
    } finally {
        btn.innerHTML = '<span>Sign In</span><i class="bx bx-right-arrow-alt"></i>';
        btn.disabled = false;
    }
});

// ── Google OAuth ──────────────────────────────────────────────────────────
document.getElementById("signInWithGoogle").addEventListener("click", async () => {
    const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${location.origin}/dashboard.html` }
    });
    if (error) showToast(error.message, "error");
});

// ── GitHub OAuth ──────────────────────────────────────────────────────────
document.getElementById("github").addEventListener("click", async () => {
    const { error } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: `${location.origin}/dashboard.html` }
    });
    if (error) showToast(error.message, "error");
});

// ── Forgot Password ───────────────────────────────────────────────────────
document.getElementById("forgotLink").addEventListener("click", (e) => {
    e.preventDefault();
    document.getElementById("forgotModal").classList.add("active");
});
document.getElementById("closeForgotModal").addEventListener("click", () => {
    document.getElementById("forgotModal").classList.remove("active");
});
document.getElementById("sendResetBtn").addEventListener("click", async () => {
    const email = document.getElementById("resetEmail").value.trim();
    if (!email) { showToast("Enter your email.", "error"); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${location.origin}/index.html`
    });
    if (error) { showToast(error.message, "error"); return; }
    showToast("Reset link sent! Check your email.", "success");
    document.getElementById("forgotModal").classList.remove("active");
});

// ── Auth State: auto-redirect if already logged in ────────────────────────
supabase.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION" && session) {
        window.location.href = "dashboard.html";
    }
});
