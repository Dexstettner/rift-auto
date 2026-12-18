/** @fileoverview Preferências avançadas da página de configuração, gravadas em uma chave independente. */
(async () => {
  const storage = window.RiftStreamStorage;
  const root = document;
  const options = (await storage.get({ advanced: {} })).advanced || {};
  for (const input of root.querySelectorAll("[data-pref]")) {
    const key = input.dataset.pref;
    if (input.type === "checkbox") input.checked = options[key] === true;
    else input.value = options[key] ?? input.value;
    input.onchange = async () => {
      if (
        ["recycle", "autoCraft", "continuousRecycle"].includes(key) &&
        input.checked &&
        !confirm(
          key === "autoCraft"
            ? "Gastar fragmentos automaticamente nas combinações marcadas?"
            : key === "continuousRecycle"
              ? "Destruir várias peças por ciclo, inclusive com XP cheio ou nível máximo?"
              : "Destruir definitivamente os equipamentos elegíveis dos tipos selecionados?"
        )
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
