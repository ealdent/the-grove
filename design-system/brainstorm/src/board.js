// Two choices for the whole board: the palette and the edge. Each is a row of
// radio buttons that sets one attribute on the board. Works without this
// script too (the board simply stays on what it was built with).
(() => {
  const board = document.querySelector('.board');
  if (!board) return;
  for (const [key, selector] of [['pal', '.pal'], ['edge', '.edge']]) {
    const options = [...board.querySelectorAll(selector)];
    if (!options.length) continue;
    const set = (value) => {
      board.dataset[key] = value;
      for (const o of options) {
        const on = o.dataset[key] === value;
        o.setAttribute('aria-checked', String(on));
        o.tabIndex = on ? 0 : -1;
      }
    };
    options.forEach((o, i) => {
      o.addEventListener('click', () => set(o.dataset[key]));
      o.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = options[(i + step + options.length) % options.length];
        set(next.dataset[key]);
        next.focus();
      });
    });
    set(board.dataset[key]);
  }
})();
