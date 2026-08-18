import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm'

const SUPABASE_URL = 'https://phgbkzvxbefidcrtagbt.supabase.co'
const SUPABASE_ANON_KEY = 'sb_publishable_xbv5T3RlyRtRymBO3pY69A_lTr1vU0s'

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// Add global mouse follower
if (typeof window !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
        const cursor = document.createElement("div");
        cursor.className = "global-mouse-follower";
        document.body.appendChild(cursor);

        const style = document.createElement("style");
        style.textContent = `
            .global-mouse-follower {
                position: fixed;
                top: 0; left: 0;
                width: 30px; height: 30px;
                background: rgba(108, 99, 255, 0.35);
                border: 1px solid rgba(108, 99, 255, 0.8);
                border-radius: 50%;
                pointer-events: none;
                z-index: 999999;
                box-shadow: 0 0 15px rgba(108, 99, 255, 0.5);
                transition: background 0.2s, width 0.2s, height 0.2s;
            }
        `;
        document.head.appendChild(style);

        if (window.gsap) {
            gsap.set(cursor, { xPercent: -50, yPercent: -50 });
            window.addEventListener("mousemove", (e) => {
                gsap.to(cursor, { x: e.clientX, y: e.clientY, duration: 0.15, ease: "power2.out" });
            });
        }

        // Add hover effects
        document.addEventListener("mouseover", (e) => {
            if (e.target.closest('button, a, input, select, .action-btn, .post-card, .event-card, .tbl-btn')) {
                cursor.style.width = "50px";
                cursor.style.height = "50px";
                cursor.style.background = "rgba(108, 99, 255, 0.1)";
            }
        });
        document.addEventListener("mouseout", (e) => {
            if (e.target.closest('button, a, input, select, .action-btn, .post-card, .event-card, .tbl-btn')) {
                cursor.style.width = "30px";
                cursor.style.height = "30px";
                cursor.style.background = "rgba(108, 99, 255, 0.35)";
            }
        });
    });
}

export default supabase