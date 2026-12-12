// Benchmark galleries share the controls but supply their own provider names and SVGs.
function initModelFilters(grid, providers, onChange) {
    const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
    const providerCounts = new Map();
    const models = new Map();
    const cards = Array.from(grid.querySelectorAll('a[data-model]'), el => {
        const provider = providers[el.dataset.provider] ? el.dataset.provider : 'other';
        const model = el.dataset.model;
        providerCounts.set(provider, (providerCounts.get(provider) || 0) + 1);
        if (!models.has(model)) models.set(model, { provider, count: 0 });
        models.get(model).count++;
        return { el, provider, model };
    });
    const providerNames = [...providerCounts.keys()].sort((a, b) => compare(providers[a].name, providers[b].name));
    const modelNames = [...models.keys()].sort(compare);
    const noResults = grid.querySelector('.no-results');
    let provider = 'all';
    let model = 'all';

    function option(value, label, count, logo) {
        const li = document.createElement('li');
        li.dataset.value = value;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        li.tabIndex = -1;
        if (logo) {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            const use = document.createElementNS(svg.namespaceURI, 'use');
            use.setAttribute('href', '#' + logo);
            svg.setAttribute('aria-hidden', 'true');
            svg.append(use);
            li.append(svg);
        }
        const text = document.createElement('span');
        text.textContent = label;
        const number = document.createElement('span');
        number.className = 'count';
        number.textContent = count;
        li.append(text, number);
        return li;
    }

    function dropdown(id, choose) {
        const dd = document.getElementById(id);
        const toggle = dd.querySelector('.dropdown-toggle');
        const current = dd.querySelector('.dd-current');
        const menu = dd.querySelector('.dropdown-menu');

        function select(item) {
            const previous = menu.querySelector('.active');
            if (previous === item) return;
            if (previous) {
                previous.classList.remove('active');
                previous.setAttribute('aria-selected', 'false');
            }
            item.classList.add('active');
            item.setAttribute('aria-selected', 'true');
            current.replaceChildren(...Array.from(item.querySelectorAll('svg, span:not(.count)'), n => n.cloneNode(true)));
        }

        function close() {
            dd.classList.remove('open');
            toggle.setAttribute('aria-expanded', 'false');
        }

        function open() {
            dd.classList.add('open');
            toggle.setAttribute('aria-expanded', 'true');
            menu.querySelector('.active').focus();
            menu.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }

        function commit(item) {
            select(item);
            choose(item.dataset.value);
            close();
            toggle.focus({ preventScroll: true });
        }

        toggle.addEventListener('click', () => dd.classList.contains('open') ? close() : open());
        toggle.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                open();
            }
        });
        menu.addEventListener('click', e => {
            const item = e.target.closest('li');
            if (item) commit(item);
        });
        menu.addEventListener('keydown', e => {
            const item = e.target;
            switch (e.key) {
                case 'ArrowDown': (item.nextElementSibling || menu.firstElementChild).focus(); break;
                case 'ArrowUp': (item.previousElementSibling || menu.lastElementChild).focus(); break;
                case 'Home': menu.firstElementChild.focus(); break;
                case 'End': menu.lastElementChild.focus(); break;
                case 'Enter': case ' ': commit(item); break;
                case 'Escape': close(); toggle.focus(); break;
                default: return;
            }
            e.preventDefault();
        });
        dd.addEventListener('focusout', e => {
            if (e.relatedTarget && !dd.contains(e.relatedTarget)) close();
        });
        document.addEventListener('click', e => {
            if (!dd.contains(e.target)) close();
        });

        return options => {
            menu.replaceChildren(...options);
            select(options[0]);
        };
    }

    function apply() {
        let shown = 0;
        for (const card of cards) {
            const match = (provider === 'all' || card.provider === provider) &&
                          (model === 'all' || card.model === model);
            card.el.style.display = match ? '' : 'none';
            if (match) shown++;
        }
        noResults.style.display = shown ? 'none' : 'block';
        if (onChange) onChange(shown, cards.length);
    }

    const setProviders = dropdown('providerDropdown', value => {
        provider = value;
        model = 'all';
        showModels();
        apply();
    });
    const setModels = dropdown('modelDropdown', value => {
        // Only explicit provider selections narrow the model menu.
        model = value;
        apply();
    });

    function showModels() {
        const all = provider === 'all';
        const label = all ? 'All Models' : 'All ' + providers[provider].name + ' Models';
        const options = [option('all', label, all ? cards.length : providerCounts.get(provider))];
        for (const name of modelNames) {
            const entry = models.get(name);
            if (all || entry.provider === provider) {
                options.push(option(name, name, entry.count, providers[entry.provider].logo));
            }
        }
        setModels(options);
    }

    setProviders([
        option('all', 'All Providers', cards.length),
        ...providerNames.map(p => option(p, providers[p].name, providerCounts.get(p), providers[p].logo))
    ]);
    showModels();
    if (onChange) onChange(cards.length, cards.length);
}
