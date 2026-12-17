/** @fileoverview Painel de gestão da aba do jogo. Confirma cada ação manual de escrita. */
(() => {
  const api = globalThis.browser || chrome;
  const el = (id) => document.getElementById(id);
  let snapshot,
    tab,
    busy = false;
  const { send, connect } = globalThis.RiftGameConnection;
  el("gameTab").onchange = () => {
    snapshot = undefined;
    el("tools").hidden = true;
    el("report").textContent = "";
  };
  for (const button of document.querySelectorAll("[data-work]"))
    button.onclick = async () => {
      if (busy) return;
      busy = true;
      el("gameTab").disabled = true;
      const action = button.dataset.work;
      if (action === "refresh") el("gameTab").onchange();
      const status = el("workStatus");
      try {
        const games = await api.tabs.query({ url: "https://riftstream.com.br/*" });
        const picker = el("gameTab");
        const chosen = Number(picker.value);
        picker.replaceChildren(
          ...games.map((t) => new Option((t.title || "RiftStream") + " · " + t.id, t.id))
        );
        if (!games.length) throw Error("Nenhuma aba do RiftStream encontrada.");
        if (games.some((t) => t.id === chosen)) picker.value = String(chosen);
        else if (games.length > 1) {
          picker.hidden = false;
          picker.prepend(new Option("Selecione a aba do jogo", ""));
          picker.value = "";
          throw Error("Selecione a aba do jogo e clique em Atualizar.");
        }
        picker.hidden = games.length < 2;
        if (action === "refresh") tab = Number(picker.value);
        if (tab !== Number(picker.value)) throw Error("Atualize o personagem da aba selecionada.");
        const selected = (id) => el(id).selectedOptions[0]?.textContent;
        const prompt = {
          craft: "Gastar fragmentos e criar " + selected("craftSlot") + " " + selected("craftTier") + "?",
          upgrade: "Gastar " + snapshot?.alchemy?.cost + " ouro para subir alquimia?",
          organize: "Reorganizar o inventário por " + selected("sortBy") + "?"
        };
        if (prompt[action] && !confirm(prompt[action])) return;
        status.textContent = "Consultando…";
        if (action === "refresh") await connect(games.find((g) => g.id === tab));
        const result = await send(
          tab,
          {
            action,
            epoch: snapshot?.epoch,
            seq: snapshot?.seq,
            id: el("bag").value,
            slot: el("craftSlot").value,
            rarity: Number(el("craftTier").value),
            by: el("sortBy").value
          },
          45000
        ).catch(() => {
          el("gameTab").onchange();
          throw Error(
            prompt[action]
              ? "Sem confirmação. Confira o inventário antes de repetir a operação."
              : "A conexão foi interrompida. Abra o jogo e clique em Atualizar personagem."
          );
        });
        if (result.error) throw Error(result.error);
        if (action === "refresh") {
          snapshot = result;
          globalThis.RiftInventoryView.render(result);
        } else if (action !== "compare") el("tools").hidden = true;
        status.textContent = result.text || "";
      } catch (err) {
        status.textContent = /context invalidated|receiving end|could not establish/i.test(err.message)
          ? "Recarregue a aba do jogo e reabra Configurações."
          : err.message;
      } finally {
        busy = false;
        el("gameTab").disabled = false;
      }
    };
})();
