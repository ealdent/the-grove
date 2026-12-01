// The edge: one choice for the whole board. Works without this script too
// (the board simply stays on the edge it was built with).
(() => {
  const board = document.querySelector('.board');
  const options = board ? [...board.querySelectorAll('.edge')] : [];
  if (!options.length) return;
  const set = (edge) => {
    board.dataset.edge = edge;
    for (const o of options) {
      const on = o.dataset.edge === edge;
      o.setAttribute('aria-checked', String(on));
      o.tabIndex = on ? 0 : -1;
    }
  };
  options.forEach((o, i) => {
    o.addEventListener('click', () => set(o.dataset.edge));
    o.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = options[(i + step + options.length) % options.length];
      set(next.dataset.edge);
      next.focus();
    });
  });
  set(board.dataset.edge);
})();
