import { feedback, busyState } from "../modules/feedback.js";
/** @fileoverview Painel de gestão da aba do jogo. Confirma cada ação manual de escrita. */
(() => {
  const el = (id) => document.getElementById(id);
  let snapshot,
    tab,
    deferred,
    busy = false,
    revision = 0;
  const { send, connect } = globalThis.RiftGameConnection;
  /** Descarta a seleção e invalida leituras anteriores. */
  function clear() {
    revision++;
    deferred?.resolve();
    deferred = null;
    tab = null;
    feedback(el("workStatus"), "empty", "");
    busyState(el("tools"), false);
    snapshot = undefined;
    el("tools").hidden = true;
    el("report").textContent = "";
    window.RiftBagView?.clear();
  }
  /** @param {string} action Consulta ou comando manual. @param {object} [game] Aba da leitura. @param {boolean} [manual] Permite oferecer recuperação por recarga. */
  async function run(action, game, manual = false) {
    if (busy) {
      if (action !== "refresh") return;
      // Só a última leitura aguarda a operação em curso. Comandos nunca são reenviados.
      deferred?.resolve();
      return new Promise((resolve) => {
        deferred = { game, manual, resolve };
      });
    }
    const picker = el("gameTab"),
      status = el("workStatus");
    if (action === "refresh") {
      clear();
      tab = game.id;
    }
    if (!tab || tab !== Number(picker.value)) return;
    const current = revision;
    busy = true;
    try {
      const selected = (id) => el(id).selectedOptions[0]?.textContent;
      const prompt = {
        craft: "Gastar fragmentos e criar " + selected("craftSlot") + " " + selected("craftTier") + "?",
        upgrade: "Gastar " + snapshot?.alchemy?.cost + " ouro para subir alquimia?",
        organize: "Reorganizar o inventário por " + selected("sortBy") + "?"
      };
      if (prompt[action] && !confirm(prompt[action])) return;
      busyState(el("tools"), true);
      const pendingText =
        {
          refresh: "Consultando inventário…",
          compare: "Comparando equipamento…",
          craft: "Criando equipamento…",
          upgrade: "Atualizando alquimia…",
          organize: "Organizando baús…"
        }[action] || "Consultando…";
      feedback(action === "refresh" ? el("stockStatus") : status, "loading", pendingText);
      if (action === "refresh") await connect(game, manual);
      if (current !== revision) return;
      let result = await send(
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
        if (current !== revision) return;
        clear();
        const reason = prompt[action]
          ? "Sem confirmação. Confira o inventário antes de repetir a operação."
          : "Conexão interrompida. Abra o jogo e clique em Atualizar.";
        feedback(status, "error", reason);
        feedback(el("stockStatus"), "error", reason);
      });
      if (current !== revision) return;
      if (action === "refresh") {
        for (const ms of [600, 1400, 2500]) {
          if (!result.retryRead) break;
          await new Promise((resolve) => {
            setTimeout(resolve, ms);
          });
          if (current !== revision || location.hash !== "#inventario") return;
          result = await send(tab, { action: "refresh" }, 45000);
          if (current !== revision) return;
        }
      }
      if (result.error) throw Error(result.error);
      if (action === "refresh") {
        snapshot = result;
        globalThis.RiftInventoryView.render(result);
      } else if (action !== "compare") {
        el("tools").hidden = true;
        window.RiftBagView?.clear();
      }
      feedback(
        status,
        "success",
        result.text || (action === "refresh" ? "Inventário atualizado." : "Operação concluída.")
      );
    } catch (err) {
      if (current !== revision) return;
      const reason = /context invalidated|receiving end|could not establish/i.test(err.message)
        ? "Recarregue a aba do jogo e reabra Configurações."
        : /^(timeout|empty)$/.test(err.message)
          ? "A aba não respondeu. Confira o jogo e clique em Atualizar."
          : err.message || "Falha na consulta. Confira a aba do jogo.";
      feedback(status, "error", reason);
      if (action === "refresh") {
        el("tools").hidden = true;
        feedback(el("stockStatus"), "error", reason);
      }
    } finally {
      busyState(el("tools"), false);
      busy = false;
      const next = deferred;
      deferred = null;
      if (next) next.resolve(run("refresh", next.game, next.manual));
    }
  }

  for (const button of document.querySelectorAll("[data-work]"))
    button.onclick = () => run(button.dataset.work);
  window.RiftDashboard = { clear, refresh: (game, manual) => run("refresh", game, manual), busy: () => busy };
})();
