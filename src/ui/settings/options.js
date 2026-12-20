/** @fileoverview Preferências avançadas da página de configuração, gravadas em uma chave independente. */
(async () => {
  const storage = window.RiftStreamStorage;
  const root = document;
  const defaults = { advanced: {}, riftProfiles: null };
  const state = await storage.get(defaults).catch((error) => {
    storage.report(error);
    return null;
  });
  if (!state) {
    for (const field of root.querySelectorAll("[data-pref]")) field.disabled = true;
    return;
  }
  let options = state.advanced || {},
    active = state.riftProfiles?.active || "";
  const updates = [];
  storage.onChanged((changes) => {
    if (changes.riftProfiles) active = changes.riftProfiles.newValue?.active || "";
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
    let saving = false,
      editing = false,
      expected,
      profile;
    input.addEventListener("input", () => {
      if (!editing) {
        expected = options[key];
        profile = active;
        editing = true;
      }
    });
    input.addEventListener("blur", () => {
      editing = false;
    });
    const restore = () => {
      if (amount) show();
      else if (input.type === "checkbox") input.checked = options[key] === true;
      else input.value = options[key] ?? initial;
    };
    updates.push(() => {
      if (!editing && !saving) restore();
    });
    /** @param {boolean|number} value Valor validado do campo. */
    async function persist(value) {
      const before = editing ? expected : options[key],
        origin = editing ? profile : active;
      saving = true;
      input.disabled = true;
      try {
        await storage.track(async () => {
          try {
            await storage.edit("advanced", key, value, before, {}, origin);
          } finally {
            const fresh = await storage.get(defaults);
            options = fresh.advanced || {};
            active = fresh.riftProfiles?.active || "";
          }
        });
      } catch (error) {
        storage.report(error);
      } finally {
        editing = false;
        saving = false;
        input.disabled = false;
        restore();
      }
    }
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
        await persist(value);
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
        editing = false;
        restore();
        return;
      }
      if (input.type !== "checkbox" && input.tagName !== "SELECT")
        input.value = Math.max(+input.min, Math.min(+input.max, Math.trunc(+input.value)));
      await persist(input.type === "checkbox" ? input.checked : +input.value);
    };
  }
})();
