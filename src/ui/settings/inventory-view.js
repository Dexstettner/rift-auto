/** @fileoverview Apresentação do inventário e das opções de alquimia. */
(() => {
  const el = (id) => document.getElementById(id);
  /** @param {object} data Resumo da aba do jogo. */
  function render(data) {
    window.RiftBagView?.render(data);
    if (el("movePlan"))
      el("movePlan").textContent = data.transfer
        ? "Próximo lote · " +
          data.transfer.itemIds.length +
          " equipamento(s) para o baú " +
          (data.transfer.chest + 1)
        : "Nenhuma transferência disponível com as regras e vagas atuais.";
    if (el("simOutput"))
      el("simOutput").textContent = data.simulation?.length
        ? data.simulation.join("\n")
        : "Sem prévia disponível.";
    const a = data.alchemy,
      m = data.metrics;
    el("report").textContent = [
      data.cls + " · " + data.gold + " ouro · " + data.protected + " itens de presets",
      a?.enabled
        ? "Alquimia " + a.level + " · XP " + a.xp + "/" + a.need + " · subir por " + a.cost + " ouro"
        : "Alquimia indisponível",
      "Ouro observado nesta aba · +" + m.goldReceived + " / −" + m.goldSpent
    ].join("\n");
    el("bag").replaceChildren(
      ...data.items.map(
        (i) =>
          new Option(
            (i.protected ? "🔒 " : i.recycle ? "♻ " : "") +
              i.name +
              " · nv " +
              i.level +
              " · baú " +
              (i.chest + 1),
            i.id
          )
      )
    );
    el("craftTier").replaceChildren(
      ...(a?.craftable || []).map((r) => new Option(window.RiftStreamConstants.RARITY_LABELS[r], r))
    );
    el("craft").disabled = !a?.craftable.length;
    el("upgrade").disabled = !a?.upgrade;
    el("tools").hidden = false;
    el("bag").onchange = () => {
      const item = data.items.find((i) => i.id === el("bag").value);
      el("compare").disabled = !item;
    };
    el("bag").onchange();
  }
  globalThis.RiftInventoryView = Object.freeze({ render });
})();
