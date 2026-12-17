/** @fileoverview Preferências avançadas da página de configuração, gravadas em uma chave independente. */
(async () => {
  const storage = window.RiftStreamStorage;
  const root = document.getElementById("advanced");
  const options = (await storage.get({ advanced: {} })).advanced || {};
  for (const input of root.querySelectorAll("[data-pref]")) {
    const key = input.dataset.pref;
    if (input.type === "checkbox") input.checked = options[key] === true;
    else input.value = options[key] ?? input.value;
    input.onchange = async () => {
      if (
        key === "recycle" &&
        input.checked &&
        !confirm("Consumir definitivamente itens elegíveis dos slots marcados a cada ciclo de alquimia?")
      ) {
        input.checked = false;
        return;
      }
      if (input.type === "checkbox") options[key] = input.checked;
      else {
        if (input.tagName !== "SELECT")
          input.value = Math.max(+input.min, Math.min(+input.max, Math.trunc(+input.value)));
        options[key] = +input.value;
      }
      await storage.set({ advanced: options });
    };
  }
})();
