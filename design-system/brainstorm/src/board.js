// Press finish: one choice for the whole board. Works without this script too
// (the board simply stays on Press).
(() => {
  const board = document.querySelector('.board');
  const options = board ? [...board.querySelectorAll('.fin')] : [];
  if (!options.length) return;
  const set = (finish) => {
    board.dataset.finish = finish;
    for (const o of options) {
      const on = o.dataset.finish === finish;
      o.setAttribute('aria-checked', String(on));
      o.tabIndex = on ? 0 : -1;
    }
  };
  options.forEach((o, i) => {
    o.addEventListener('click', () => set(o.dataset.finish));
    o.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = options[(i + step + options.length) % options.length];
      set(next.dataset.finish);
      next.focus();
    });
  });
  set(board.dataset.finish || 'press');
})();
