/** @fileoverview Navegação horizontal de séries temporais com uma única parada de Tab. */
/** @param {HTMLElement} root Região estável do gráfico.
 * @param {HTMLElement[]} items Intervalos em ordem cronológica.
 * @param {number} initial Índice inicial quando o gráfico ainda não foi explorado.
 * @param {Function} replace Substitui o conteúdo sem recriar a região externa.
 * @param {Function} describe Exibe o valor do intervalo em foco. */
export function chartFocus(root, items, initial, replace, describe) {
  const active = root.ownerDocument?.activeElement;
  const restore = !!active && root.contains(active);
  const current = Math.min(items.length - 1, Math.max(0, Number(root.dataset?.interval ?? initial)));
  replace();
  if (!items.length) return;
  /** @param {number} index Destino acessível pelo próximo Tab. */
  function select(index) {
    if (root.dataset) root.dataset.interval = String(index);
    for (const [i, item] of items.entries()) item.tabIndex = i === index ? 0 : -1;
    describe(items[index]);
  }
  for (const [i, item] of items.entries()) {
    item.tabIndex = i === current ? 0 : -1;
    item.onfocus = () => select(i);
    item.onkeydown = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.defaultPrevented) return;
      const next = {
        ArrowLeft: Math.max(0, i - 1),
        ArrowRight: Math.min(items.length - 1, i + 1),
        Home: 0,
        End: items.length - 1
      };
      if (!Object.hasOwn(next, e.key)) return;
      e.preventDefault();
      items[next[e.key]].focus();
    };
  }
  if (restore) items[current].focus({ preventScroll: true });
}
