(() => {
  const search = document.querySelector('.card-search');
  const input = search.querySelector('input');
  const count = search.querySelector('output');
  const cards = Array.from(document.getElementById(input.getAttribute('aria-controls')).children,
    card => ({ card, text: card.textContent.toLowerCase() }));

  function filter() {
    const words = input.value.toLowerCase().trim().split(/\s+/);
    let matches = 0;
    for (const { card, text } of cards) {
      const hidden = !words.every(word => text.includes(word));
      if (card.hidden !== hidden) card.hidden = hidden;
      if (!hidden) matches++;
    }
    count.value = matches ? `${matches} of ${cards.length}` : 'No matches';
  }

  input.addEventListener('input', filter);
  // Reconcile the browser's restored search field when returning from a card.
  window.addEventListener('pageshow', filter);
  filter();
  search.hidden = false;
})();
