const field = document.getElementById("server");
const error = document.getElementById("error");
window.syntrixDesktop.getServerUrl().then(value => { if (value) field.value = value; });
document.getElementById("connect").addEventListener("click", async () => {
  error.textContent = "";
  try {
    const value = await window.syntrixDesktop.setServerUrl(field.value);
    window.location.href = value;
  } catch (e) { error.textContent = e.message || "Enter a valid HTTP or HTTPS server address."; }
});
field.addEventListener("keydown", e => { if (e.key === "Enter") document.getElementById("connect").click(); });
