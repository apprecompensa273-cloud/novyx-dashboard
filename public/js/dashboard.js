// ============================================================
// NOVYX DASHBOARD — JavaScript
// ============================================================

// ── TOAST ──
function showToast(msg, type = "success") {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast";
    document.body.appendChild(toast);
  }
  toast.className = `toast ${type}`;
  toast.innerHTML = `${type === "success" ? "✅" : "❌"} ${msg}`;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3500);
}

// ── SALVAR CONFIG ──
const configForm = document.getElementById("config-form");
if (configForm) {
  configForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = configForm.querySelector("[type=submit]");
    btn.disabled = true;
    btn.textContent = "Salvando...";

    const guildId = configForm.dataset.guild;
    const body = Object.fromEntries(new FormData(configForm));

    try {
      const res = await fetch(`/dashboard/${guildId}/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.success) showToast("Configurações salvas com sucesso!");
      else showToast(data.error || "Erro ao salvar.", "error");
    } catch {
      showToast("Erro de conexão.", "error");
    }

    btn.disabled = false;
    btn.textContent = "💾 Salvar";
  });
}

// ── REMOVER WARN ──
document.querySelectorAll(".btn-remove-warn").forEach(btn => {
  btn.addEventListener("click", async () => {
    if (!confirm("Remover este aviso?")) return;
    const warnId  = btn.dataset.warn;
    const guildId = btn.dataset.guild;

    try {
      const res = await fetch(`/dashboard/${guildId}/warns/${warnId}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        btn.closest("tr").remove();
        showToast("Aviso removido!");
      } else {
        showToast("Erro ao remover.", "error");
      }
    } catch {
      showToast("Erro de conexão.", "error");
    }
  });
});

// ── TABS ──
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(target)?.classList.add("active");
  });
});
