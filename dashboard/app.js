(function () {
  'use strict';

  var radar = window.RADAR;
  var mount = document.getElementById('board');
  if (!radar || !mount) return;

  var state = { query: '', category: 'all', view: 'pre-token', order: 'value', direction: -1, opened: null };
  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  var compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

  function element(tag, attributes, children) {
    var node = document.createElement(tag);
    Object.keys(attributes || {}).forEach(function (key) {
      var value = attributes[key];
      if (key === 'text') node.textContent = value;
      else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
      else if (value !== null && value !== undefined) node.setAttribute(key, value);
    });
    (children || []).forEach(function (child) {
      if (child !== null && child !== undefined) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function dollars(value) {
    return value === null || value === undefined ? 'Not reported' : '$' + compact.format(value);
  }

  function percent(value) {
    if (value === null || value === undefined) return 'Not reported';
    return (value > 0 ? '+' : '') + value.toFixed(2) + '%';
  }

  function ageLabel(days) {
    if (days === null || days === undefined) return 'Unknown';
    return days >= 365 ? (days / 365).toFixed(1) + ' years' : Math.round(days) + ' days';
  }

  function explainValue(record) {
    var model = radar.model;
    var growth = record.change_7d === null ? 0 : record.change_7d;
    var clipped = Math.min(model.growth_cap, Math.max(model.growth_floor, growth));
    var age = record.age_days === null ? model.unknown_age_days : record.age_days;
    var growthFactor = 1 + clipped / 100 * model.growth_weight;
    var maturityFactor = model.maturity_floor + Math.min(age, model.maturity_days) / model.maturity_days * model.maturity_range;
    return Math.max(1, Math.round(record.tvl_usd * model.base_multiple * growthFactor * maturityFactor));
  }

  function chosenRows() {
    var needle = state.query.trim().toLowerCase();
    return radar.rows.filter(function (record) {
      if (state.category !== 'all' && (record.category || 'Other') !== state.category) return false;
      if (!needle) return true;
      var text = [record.name, record.slug, record.category, (record.chains || []).join(' ')].join(' ').toLowerCase();
      return text.indexOf(needle) !== -1;
    });
  }

  function orderedRows(list) {
    var field = state.order;
    return list.slice().sort(function (a, b) {
      var left = field === 'name' ? a.name.toLowerCase()
        : field === 'tvl' ? a.tvl_usd
          : field === 'growth' ? (a.change_7d ?? -Infinity)
            : field === 'age' ? (a.age_days ?? Infinity) : a.implied_value_usd;
      var right = field === 'name' ? b.name.toLowerCase()
        : field === 'tvl' ? b.tvl_usd
          : field === 'growth' ? (b.change_7d ?? -Infinity)
            : field === 'age' ? (b.age_days ?? Infinity) : b.implied_value_usd;
      if (left < right) return -state.direction;
      if (left > right) return state.direction;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function putHash() {
    var params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.opened) params.set('p', state.opened);
    window.history.replaceState(null, '', params.size ? '#' + params.toString() : window.location.pathname);
  }

  function restoreHash() {
    var params = new URLSearchParams(window.location.hash.slice(1));
    state.query = params.get('q') || '';
    state.category = params.get('category') || 'all';
    state.opened = params.get('p');
  }

  function masthead() {
    return element('header', { class: 'masthead' }, [
      element('div', { class: 'brand' }, [element('span', { class: 'brand-mark' }), element('span', { text: 'TOKEN RADAR' })]),
      element('div', { class: 'stamp' }, [
        element('span', { text: 'Snapshot ' + radar.as_of }),
        element('span', { text: 'DefiLlama protocol index' }),
        element('span', { text: radar.model_version + ' valuation model' }),
      ]),
    ]);
  }

  function overview() {
    var title = radar.board_size + ' protocols with no token recorded';
    return element('section', { class: 'overview' }, [
      element('div', { class: 'intro' }, [
        element('p', { class: 'eyebrow', text: 'TOKEN LAUNCH RADAR · ' + radar.as_of }),
        element('h1', { text: title }),
        element('p', { class: 'lede', text: 'Ranked by a transparent estimate built from TVL, seven-day growth and protocol age. Snapshot token fields are evidence, not a guarantee that no token exists.' }),
      ]),
      element('dl', { class: 'stats' }, [
        stat('Board size', radar.board_size),
        stat('Watchlist covered', radar.watchlist_size + ' / ' + radar.watchlist_size),
        stat('Early candidates', radar.early_size),
        stat('Live tokens set aside', radar.live_size),
      ]),
    ]);
  }

  function stat(label, number) {
    return element('div', { class: 'stat' }, [element('dt', { text: label }), element('dd', { text: String(number) })]);
  }

  function toolbar() {
    var names = Array.from(new Set(radar.rows.map(function (record) { return record.category || 'Other'; }))).sort();
    var search = element('input', { type: 'search', id: 'search', value: state.query, placeholder: 'Name, slug or chain', 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.query = search.value; putHash(); paint(); });
    var select = element('select', { id: 'category', 'aria-label': 'Filter by category' }, [
      element('option', { value: 'all', text: 'Every category' }),
    ].concat(names.map(function (name) { return element('option', { value: name, text: name, selected: name === state.category ? 'selected' : null }); })));
    select.addEventListener('change', function () { state.category = select.value; putHash(); paint(); });
    var pre = element('button', { type: 'button', class: state.view === 'pre-token' ? 'selected' : '', text: 'Pre-token radar', onclick: function () { state.view = 'pre-token'; paint(); } });
    var live = element('button', { type: 'button', class: state.view === 'live' ? 'selected' : '', text: 'Live tokens', onclick: function () { state.view = 'live'; paint(); } });
    return element('div', { class: 'toolbar' }, [
      field('Search', search), field('Category', select),
      element('div', { class: 'field' }, [element('span', { class: 'label', text: 'Universe' }), element('div', { class: 'switch' }, [pre, live])]),
      element('span', { class: 'row-count', text: state.view === 'live' ? radar.live_size + ' market records' : chosenRows().length + ' rows' }),
    ]);
  }

  function field(label, control) {
    var id = control.id;
    return element('label', { class: 'field', for: id }, [element('span', { class: 'label', text: label }), control]);
  }

  function sortable(key, title) {
    return element('th', { scope: 'col' }, [element('button', { type: 'button', text: title + (state.order === key ? (state.direction < 0 ? ' ↓' : ' ↑') : ''), onclick: function () {
      if (state.order === key) state.direction *= -1;
      else { state.order = key; state.direction = -1; }
      paint();
    } })]);
  }

  function resultTable(records, market) {
    var header = market
      ? [element('th', { scope: 'col', text: 'Protocol' }), sortable('tvl', 'TVL'), sortable('growth', '7d'), element('th', { scope: 'col', text: 'Market cap' })]
      : [sortable('value', 'Rank / value'), element('th', { scope: 'col', text: 'Protocol' }), sortable('tvl', 'TVL'), sortable('growth', '7d'), sortable('age', 'Age listed'), sortable('value', 'Implied value'), element('th', { scope: 'col', text: 'Token record' })];
    var body = element('tbody');
    records.forEach(function (record) { body.appendChild(market ? marketRow(record) : boardRow(record)); });
    var table = element('table', {}, [
      element('caption', { text: market ? 'Protocols with a token record, shown separately by market cap.' : 'Protocols whose snapshot records no token, strongest implied value first. Select a row for its model and farm plan.' }),
      element('thead', {}, [element('tr', {}, header)]), body,
    ]);
    if (!records.length) return element('div', { class: 'empty', text: 'No protocols match these filters. Clear the search or choose another category.' });
    return element('div', { class: 'table-frame' }, [table]);
  }

  function boardRow(record) {
    var title = [record.category || 'Other', 'on', (record.chains || []).slice(0, 2).join(', ') || 'chain not reported'].join(' ');
    var click = function () { openRecord(record.slug); };
    var row = element('tr', { tabindex: '0', 'aria-label': record.name + ', rank ' + record.rank, onclick: click, onkeydown: function (event) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); click(); }
    } }, [
      element('td', { class: 'numeric', text: String(record.rank) }),
      element('td', {}, [element('strong', { text: record.name }), element('span', { class: 'secondary', text: title })]),
      element('td', { class: 'numeric', text: dollars(record.tvl_usd) }),
      element('td', { class: record.change_7d >= 0 ? 'positive numeric' : 'negative numeric', text: percent(record.change_7d) }),
      element('td', { class: 'numeric', text: ageLabel(record.age_days) }),
      element('td', { class: 'numeric value-cell' }, [
        element('span', { class: 'meter', 'aria-hidden': 'true' }, [element('i', { style: `width:${Math.max(3, record.implied_value_usd / (radar.rows[0].implied_value_usd || 1) * 100)}%` })]),
        element('strong', { text: dollars(record.implied_value_usd) }),
      ]),
      element('td', {}, [element('span', { class: 'token-state', text: 'No token recorded' })]),
    ]);
    return row;
  }

  function marketRow(record) {
    return element('tr', {}, [
      element('td', {}, [element('strong', { text: record.name }), element('span', { class: 'secondary', text: (record.category || 'Other') + ' · ' + (record.chains || []).join(', ') })]),
      element('td', { class: 'numeric', text: dollars(record.tvl_usd) }),
      element('td', { class: 'numeric', text: percent(record.change_7d) }),
      element('td', { class: 'numeric', text: dollars(record.mcap_usd) }),
    ]);
  }

  function fieldLine(label, value) {
    return element('div', { class: 'detail-line' }, [element('span', { text: label }), element('strong', { text: value })]);
  }

  function openRecord(slug) {
    var record = radar.rows.find(function (entry) { return entry.slug === slug; });
    if (!record) return;
    state.opened = slug;
    putHash();
    var dialog = document.getElementById('protocol-detail');
    dialog.replaceChildren();
    dialog.appendChild(element('div', { class: 'detail-top' }, [
      element('p', { class: 'eyebrow', text: 'RANK ' + record.rank + ' OF ' + radar.board_size }),
      element('button', { type: 'button', class: 'close', text: 'Close', onclick: function () { dialog.close(); } }),
    ]));
    dialog.appendChild(element('h2', { text: record.name }));
    dialog.appendChild(element('p', { class: 'secondary detail-sub', text: (record.category || 'Other') + ' · ' + ((record.chains || []).join(', ') || 'chain not reported') }));
    dialog.appendChild(element('section', { class: 'detail-section' }, [
      element('h3', { text: 'Implied value' }),
      fieldLine('TVL', dollars(record.tvl_usd)),
      fieldLine('Seven-day change', percent(record.change_7d)),
      fieldLine('Protocol age', ageLabel(record.age_days)),
      fieldLine('Growth multiplier', String(record.growth_multiplier)),
      fieldLine('Maturity multiplier', String(record.maturity_multiplier)),
      fieldLine('Estimate', dollars(record.implied_value_usd)),
      element('p', { class: 'small-note', text: 'The page recomputes this estimate as ' + dollars(explainValue(record)) + '. Age uses first-listed date as a maturity proxy. This is an estimate, not a token price or launch forecast.' }),
    ]));
    dialog.appendChild(element('section', { class: 'detail-section' }, [
      element('h3', { text: 'Farm plan' }),
      element('ol', { class: 'steps' }, record.farm_steps.map(function (step) {
        var split = step.split(' Cost: ');
        return element('li', {}, [element('strong', { text: split[0] }), element('span', { class: 'cost', text: split[1] || '' })]);
      })),
    ]));
    if (!dialog.open) dialog.showModal();
  }

  function modelNotes() {
    var model = radar.model;
    var formula = 'round(TVL × ' + model.base_multiple + ' × (1 + clamp(7d change, ' + model.growth_floor + ', ' + model.growth_cap + ') / 100 × ' + model.growth_weight + ') × (' + model.maturity_floor + ' + min(age, ' + model.maturity_days + 'd) / ' + model.maturity_days + ' × ' + model.maturity_range + '))';
    return element('aside', { class: 'method' }, [
      element('p', { class: 'eyebrow', text: 'MODEL · ' + radar.model_version }),
      element('h2', { text: 'How the estimate works' }),
      element('p', { class: 'formula', text: formula }),
      element('p', { class: 'small-note', text: 'Every row uses the same rule and the same snapshot fields. Early candidates are screened for exchange, bridge, wrapper and staking products before ranking. The watchlist is fully included; live-token records sit in their own view.' }),
    ]);
  }

  function render() {
    mount.replaceChildren();
    var frame = element('div', { class: 'page' }, [
      masthead(), overview(), toolbar(),
      element('section', { class: 'results' }, [resultTable(state.view === 'live' ? radar.live : orderedRows(chosenRows()), state.view === 'live')]),
      state.view === 'pre-token' ? modelNotes() : null,
    ]);
    mount.appendChild(frame);
    var dialog = document.createElement('dialog');
    dialog.id = 'protocol-detail';
    dialog.className = 'detail-panel';
    dialog.addEventListener('close', function () { state.opened = null; putHash(); });
    mount.appendChild(dialog);
    if (state.opened) openRecord(state.opened);
  }

  function paint() {
    var searchWasActive = document.activeElement && document.activeElement.id === 'search';
    var cursor = searchWasActive ? document.activeElement.selectionStart : null;
    render();
    if (searchWasActive) {
      var search = document.getElementById('search');
      search.focus();
      if (cursor !== null) search.setSelectionRange(cursor, cursor);
    }
  }

  restoreHash();
  render();
})();
