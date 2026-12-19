/** @fileoverview Preferências avançadas da página de configuração, gravadas em uma chave independente. */
(async () => {
  const storage = window.RiftStreamStorage;
  const root = document;
  let options = (await storage.get({ advanced: {} })).advanced || {};
  const updates = [];
  storage.onChanged((changes) => {
    if (!changes.advanced) return;
    options = changes.advanced.newValue || {};
    for (const fn of updates) fn();
  });
  for (const input of root.querySelectorAll("[data-pref]")) {
    const key = input.dataset.pref;
    const initial = input.value;
    if (input.type === "checkbox") input.checked = options[key] === true;
    else input.value = options[key] ?? input.value;
    const amount = [
      "reserve",
      "cap_gold",
      "cap_items",
      "cap_gems",
      "cap_scrolls",
      "fragmentReserve"
    ].includes(key);
    const max = Number(input.max);
    const saved = () => Number(options[key] ?? input.defaultValue);
    const show = () => {
      input.value = window.RiftAmounts.format(saved());
      input.title = saved().toLocaleString("pt-BR");
    };
    if (amount) {
      input.type = "text";
      input.classList.add("amount");
      input.maxLength = 24;
      show();
      input.onfocus = () => {
        input.value = String(saved());
        input.select();
      };
      input.onblur = show;
      input.onkeydown = (event) => {
        if (event.key === "Enter") input.blur();
        if (event.key === "Escape") {
          show();
          input.blur();
        }
      };
    }
    updates.push(() => {
      if (amount) show();
      else if (input.type === "checkbox") input.checked = options[key] === true;
      else input.value = options[key] ?? initial;
    });
    input.onchange = async () => {
      if (amount) {
        const value = window.RiftAmounts.parse(input.value, max);
        if (value === null) {
          show();
          window.alert(
            "Valor inválido. Use um inteiro entre 0 e " +
              max.toLocaleString("pt-BR") +
              " ou uma abreviação como 5K. O valor anterior foi mantido."
          );
          return;
        }
        options[key] = value;
        show();
        await storage.set({ advanced: options });
        return;
      }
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
