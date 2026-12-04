import { requireApiUser } from "@/lib/apiAuth";
import PAGE from "@/lib/gas/page";

export const dynamic = "force-dynamic";

// google.script.run → /api/maint/rpc, so the Apps Script page runs unchanged inside the MIS
const SHIM = `<script>
(function(){
  function mk(ok, fail){
    return new Proxy({}, { get: function(_, k){
      if (k === "withSuccessHandler") return function(h){ return mk(h, fail); };
      if (k === "withFailureHandler") return function(h){ return mk(ok, h); };
      if (k === "withUserObject") return function(){ return mk(ok, fail); };
      return function(){
        var args = Array.prototype.slice.call(arguments);
        fetch("/api/maint/rpc", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fn: k, args: args }) })
          .then(function(r){ return r.json().catch(function(){ return { ok: false, error: "Server error (" + r.status + ")" }; }); })
          .then(function(j){ if (j && j.ok) { if (ok) ok(j.result); } else { var e = new Error((j && j.error) || "Request failed"); if (fail) fail(e); else console.error(e); } })
          .catch(function(e){ if (fail) fail(e); else console.error(e); });
      };
    }});
  }
  window.google = { script: { run: mk(null, null), host: { close: function(){}, setHeight: function(){}, editor: {} } } };
})();
</script>`;

// MIS split: Dies + Spare Parts show on Dies & Tooling (/dies); everything else on Machine Maintenance.
const VIEW = `<script>
(function(){
  var V = "__VIEW__", TOOL = { dies: 1, parts: 1 };
  var css = V === "tooling"
    ? '#tabs,#importBtn,#logIssueBtn{display:none!important}'
    : '#tabs a[href="#dies"],#tabs a[href="#parts"]{display:none!important}';
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  function title(){
    if (V !== "tooling") return;
    var t = document.querySelector("header h1"); if (t) t.textContent = (location.hash || "").slice(1) === "parts" ? "Spare Parts" : "Dies";
    document.title = t ? t.textContent : document.title;
  }
  function check(){
    var h = (location.hash || "").slice(1);
    title();
    if (V === "tooling") {
      if (!h) { history.replaceState(null, "", "#dies"); return; }
      if (!TOOL[h]) { window.top.location.href = "/maintenance#" + h; }
    } else if (TOOL[h]) { window.top.location.href = h === "parts" ? "/spare-parts" : "/dies"; return; }
    if (V === "tooling" && TOOL[h]) {
      var want = h === "parts" ? "/spare-parts" : "/dies";
      try { if (window.top.location.pathname !== want) { window.top.location.href = want; return; } } catch (e) {}
    }
    try { window.top.history.replaceState(null, "", window.top.location.pathname); } catch (e) {}
  }
  window.addEventListener("hashchange", check);
  check();
})();
</script>`;

export async function GET(req: Request) {
  const user = await requireApiUser();
  const view = new URL(req.url).searchParams.get("view") === "tooling" ? "tooling" : "maint";
  if (!user || !(view === "tooling" ? user.pages.includes("dies") || user.pages.includes("spare-parts") : user.pages.includes("maintenance"))) return new Response("Not signed in", { status: 401 });
  const i = PAGE.search(/<script[\s>]/i);
  let html = i >= 0 ? PAGE.slice(0, i) + SHIM + PAGE.slice(i) : SHIM + PAGE;
  const tail = VIEW.replace("__VIEW__", view);
  html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tail + "</body>") : html + tail;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "SAMEORIGIN" } });
}
