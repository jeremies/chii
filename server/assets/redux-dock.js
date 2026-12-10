/* global window, document, location, requestAnimationFrame, MutationObserver */
(function chiiReduxDock() {
  if (window.__atresChiiReduxDock) return;
  window.__atresChiiReduxDock = true;

  var ui = {
    actions: [],
    selectedId: null,
    pinned: false,
    detail: null,
    tab: 'action',
    error: 'Connecting to the page through Chii.',
  };

  var host = document.createElement('div');
  host.id = 'atres-chii-redux';
  var shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML =
    '<style>' +
    ':host { display: block; color: var(--sys-color-on-surface, CanvasText); }' +
    '.dock { box-sizing: border-box; height: 100%; display: flex; flex-direction: column; background: var(--sys-color-cdt-base-container, Canvas); color: var(--sys-color-on-surface, CanvasText); font: 12px/1.4 system-ui, sans-serif; }' +
    'header, .tabs { display: flex; align-items: center; gap: 8px; }' +
    'header { padding: 6px 10px; background: var(--sys-color-cdt-base, Canvas); }' +
    'h1 { margin: 0; font-size: 12px; letter-spacing: -0.02em; }' +
    '#status { margin: 0; color: var(--sys-color-on-surface-subtle, GrayText); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
    'input, button { font: inherit; color: inherit; }' +
    'input { width: 180px; padding: 3px 8px; border: 1px solid var(--sys-color-divider, GrayText); border-radius: 4px; background: var(--sys-color-cdt-base-container, Field); color: var(--sys-color-on-surface, FieldText); }' +
    'button { background: var(--sys-color-surface, ButtonFace); border: 1px solid var(--sys-color-divider, GrayText); border-radius: 4px; padding: 3px 8px; cursor: pointer; color: var(--sys-color-on-surface, ButtonText); }' +
    'button:focus-visible, summary:focus-visible, .action:focus-visible { outline: 2px solid var(--sys-color-state-focus-ring, AccentColor); outline-offset: 2px; }' +
    '.split { display: grid; grid-template-columns: minmax(220px, 42%) 1fr; min-height: 0; flex: 1; }' +
    '.detail-wrap { display: flex; flex-direction: column; min-height: 0; }' +
    '.detail { flex: 1; }' +
    '.actions, .detail { min-height: 0; overflow: auto; }' +
    '.actions { border-right: 1px solid var(--sys-color-divider, GrayText); }' +
    '.action { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px; width: 100%; text-align: left; border: 0; border-radius: 0; background: transparent; padding: 5px 8px; }' +
    '.action[aria-selected="true"] { background: var(--sys-color-tonal-container, Highlight); color: var(--sys-color-on-tonal-container, HighlightText); }' +
    '.type { display: flex; gap: 8px; min-width: 0; overflow: hidden; font-family: ui-monospace, monospace; }' +
    '.name { flex: none; font-weight: 650; }' +
    '.action:not([aria-selected="true"]) .name { color: var(--sys-color-primary, AccentColor); }' +
    '.arg { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }' +
    '.action:not([aria-selected="true"]) .arg { color: var(--sys-color-on-surface-subtle, GrayText); }' +
    '.action.has-error:not([aria-selected="true"]) .name { color: var(--sys-color-error, CanvasText); }' +
    '.tabs { border-bottom: 1px solid var(--sys-color-divider, GrayText); padding: 0 8px; }' +
    '.tabs button[aria-selected="true"] { border-bottom: 2px solid var(--sys-color-primary, AccentColor); color: var(--sys-color-on-surface, CanvasText); }' +
    '.tabs button { border: 0; border-radius: 0; background: transparent; color: var(--sys-color-on-surface-subtle, GrayText); }' +
    '.detail { padding: 8px 10px 16px; font-family: ui-monospace, monospace; }' +
    '.tree-children { margin-left: 14px; }' +
    '.leaf { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px; align-items: start; }' +
    '.key { color: var(--sys-color-primary, AccentColor); white-space: nowrap; }' +
    '.val { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }' +
    '.error { color: var(--sys-color-error, CanvasText); font-family: system-ui, sans-serif; white-space: pre-wrap; }' +
    '</style>' +
    '<aside class="dock" aria-label="Redux actions">' +
    '<header><h1>Redux</h1><p id="status" role="status"></p>' +
    '<label><span style="position:absolute;width:1px;height:1px;overflow:hidden;">Filter actions</span>' +
    '<input id="filter" type="search" placeholder="Filter actions" autocomplete="off" /></label>' +
    '<button id="clear" type="button">Clear</button></header>' +
    '<div class="split"><div id="actions" class="actions" role="listbox" aria-label="Dispatched actions" tabindex="0"></div>' +
    '<section class="detail-wrap"><div class="tabs" role="tablist" aria-label="Action detail">' +
    '<button id="tab-action" type="button" role="tab" aria-selected="true">Action</button>' +
    '<button id="tab-error" type="button" role="tab" aria-selected="false">Error</button>' +
    '<button id="tab-state" type="button" role="tab" aria-selected="false">State</button>' +
    '</div><div id="detail" class="detail"></div></section></div></aside>';

  var statusEl = shadow.getElementById('status');
  var actionsEl = shadow.getElementById('actions');
  var detailEl = shadow.getElementById('detail');
  var filterEl = shadow.getElementById('filter');
  var socket = null;
  var nextId = 800000;
  var pending = {};

  function renderValue(key, value, depth) {
    if (value !== null && typeof value === 'object') {
      var details = document.createElement('details');
      if (depth < 1) details.open = true;
      var summary = document.createElement('summary');
      var size = Array.isArray(value) ? value.length : Object.keys(value).length;
      summary.textContent = key + (Array.isArray(value) ? ' [' + size + ']' : ' {' + size + '}');
      var children = document.createElement('div');
      children.className = 'tree-children';
      Object.keys(value).forEach(function (childKey) {
        children.append(renderValue(childKey, value[childKey], depth + 1));
      });
      details.append(summary, children);
      return details;
    }
    var row = document.createElement('div');
    row.className = 'leaf';
    var keyEl = document.createElement('span');
    keyEl.className = 'key';
    keyEl.textContent = key;
    var valEl = document.createElement('span');
    valEl.className = 'val';
    valEl.textContent = value === null ? 'null' : JSON.stringify(value);
    row.append(keyEl, valEl);
    return row;
  }

  function filtered() {
    var query = filterEl.value.trim().toLowerCase();
    if (!query) return ui.actions;
    return ui.actions.filter(function (item) {
      return (
        item.type.toLowerCase().indexOf(query) !== -1 ||
        (item.arg || '').toLowerCase().indexOf(query) !== -1 ||
        (item.error || '').toLowerCase().indexOf(query) !== -1
      );
    });
  }

  function renderActions() {
    var items = filtered();
    actionsEl.replaceChildren();
    if (!items.length) {
      var empty = document.createElement('p');
      empty.className = 'error';
      empty.textContent = ui.actions.length
        ? 'No actions match that filter.'
        : 'Waiting for the first dispatch.';
      actionsEl.append(empty);
      return;
    }
    items.forEach(function (item, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'action' + (item.error ? ' has-error' : '');
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', item.id === ui.selectedId ? 'true' : 'false');
      var indexEl = document.createElement('span');
      indexEl.textContent = String(index);
      var typeEl = document.createElement('span');
      typeEl.className = 'type';
      var nameEl = document.createElement('span');
      nameEl.className = 'name';
      nameEl.textContent = item.type;
      typeEl.append(nameEl);
      if (item.arg) {
        var argEl = document.createElement('span');
        argEl.className = 'arg';
        argEl.textContent = item.arg;
        typeEl.append(argEl);
      }
      if (item.error) {
        var errorEl = document.createElement('span');
        errorEl.className = 'arg';
        errorEl.textContent = item.error;
        typeEl.append(errorEl);
      }
      button.append(indexEl, typeEl);
      button.addEventListener('click', function () {
        selectAction(item.id, true);
      });
      actionsEl.append(button);
    });
  }

  function renderDetail() {
    detailEl.replaceChildren();
    if (ui.error && !ui.detail) {
      var error = document.createElement('p');
      error.className = 'error';
      error.textContent = ui.error;
      detailEl.append(error);
      return;
    }
    if (!ui.detail) return;
    if (ui.tab === 'error') {
      var failed = document.createElement('p');
      failed.className = 'error';
      failed.textContent = ui.detail.error || 'This action did not fail.';
      detailEl.append(failed);
      return;
    }
    var value = ui.tab === 'state' ? ui.detail.state : ui.detail.action;
    detailEl.append(renderValue(ui.tab, value, 0));
  }

  function render() {
    statusEl.textContent =
      ui.error || ui.actions.length + ' action' + (ui.actions.length === 1 ? '' : 's');
    renderActions();
    renderDetail();
  }

  function clientSocketUrl() {
    var params = new URLSearchParams(location.search);
    var raw = params.get('wss') || params.get('ws');
    if (!raw) return null;
    var text = raw;
    try {
      text = decodeURIComponent(raw);
    } catch {
      text = raw;
    }
    if (!/^wss?:\/\//.test(text)) {
      var useSecure = Boolean(params.get('wss')) || location.protocol === 'https:';
      text = (useSecure ? 'wss://' : 'ws://') + text.replace(/^\/+/, '');
    }
    var url = new URL(text);
    var target = url.searchParams.get('target');
    if (!target) return null;
    var parts = url.pathname.split('/');
    var clientIndex = parts.lastIndexOf('client');
    if (clientIndex === -1 || clientIndex === parts.length - 1) return null;
    parts[clientIndex + 1] = 'redux' + Math.random().toString(36).slice(2, 10);
    url.pathname = parts.slice(0, clientIndex + 2).join('/');
    url.search = '?target=' + encodeURIComponent(target);
    url.hash = '';
    return url.toString();
  }

  function send(method, params) {
    return new Promise(function (resolve, reject) {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        reject(new Error('Chii socket is not open'));
        return;
      }
      var id = nextId;
      nextId += 1;
      var timer = setTimeout(function () {
        if (!pending[id]) return;
        delete pending[id];
        reject(new Error('The page did not answer Runtime.evaluate'));
      }, 8000);
      pending[id] = { resolve: resolve, reject: reject, timer: timer };
      socket.send(JSON.stringify({ id: id, method: method, params: params }));
    });
  }

  function settle(message) {
    var waiter = pending[message.id] || pending[Number(message.id)];
    if (!waiter) return;
    delete pending[message.id];
    delete pending[Number(message.id)];
    clearTimeout(waiter.timer);
    if (message.error) {
      waiter.reject(new Error(message.error.message || 'Chii evaluate failed'));
      return;
    }
    waiter.resolve(message.result || {});
  }

  function evaluate(expression) {
    return send('Runtime.evaluate', { expression: expression }).then(function (result) {
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.text || 'Evaluate threw on the page');
      }
      var remote = result.result;
      if (!remote || typeof remote.value !== 'string') {
        throw new Error('Chii did not return a string');
      }
      return JSON.parse(remote.value);
    });
  }

  function pullList() {
    return evaluate(
      'JSON.stringify(window.__atresReduxInspector && window.__atresReduxInspector.list ? window.__atresReduxInspector.list() : null)'
    );
  }

  function pullDetail(id) {
    return evaluate(
      'JSON.stringify(window.__atresReduxInspector && window.__atresReduxInspector.get ? window.__atresReduxInspector.get(' +
        Number(id) +
        ') : null)'
    );
  }

  function selectAction(id, fromUser) {
    var latest = ui.actions.length ? ui.actions[ui.actions.length - 1].id : null;
    ui.pinned = fromUser ? id !== latest : ui.pinned;
    ui.selectedId = id;
    return pullDetail(id).then(function (detail) {
      ui.detail = detail;
      if (ui.detail && ui.detail.error) ui.tab = 'error';
      render();
    });
  }

  function sync() {
    return pullList().then(function (listed) {
      if (!listed) {
        ui.error = 'Waiting for the React store on the page.';
        render();
        return;
      }
      var signature = listed
        .map(function (item) {
          return item.id;
        })
        .join(',');
      var previous = ui.actions
        .map(function (item) {
          return item.id;
        })
        .join(',');
      ui.actions = listed;
      ui.error = '';
      var latest = listed.length ? listed[listed.length - 1].id : null;
      if (!ui.pinned && latest && latest !== ui.selectedId) {
        return selectAction(latest, false);
      }
      if (signature !== previous) render();
    });
  }

  function connect() {
    var url = clientSocketUrl();
    if (!url) {
      ui.error = 'Open this panel from a Chii inspect link.';
      render();
      return;
    }
    socket = new WebSocket(url);
    socket.addEventListener('open', function () {
      ui.error = 'Listening for dispatches.';
      render();
      sync().catch(function (error) {
        ui.error = error.message;
        render();
      });
    });
    socket.addEventListener('message', function (event) {
      Promise.resolve(event.data)
        .then(function (data) {
          if (data instanceof Blob) return data.text();
          if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
          return String(data);
        })
        .then(function (text) {
          var message = JSON.parse(text);
          if (Array.isArray(message)) message.forEach(settle);
          else settle(message);
        })
        .catch(function () {});
    });
    socket.addEventListener('error', function () {
      ui.error = 'Could not open the Chii client socket. Reload this DevTools tab.';
      render();
    });
  }

  shadow.getElementById('clear').addEventListener('click', function () {
    evaluate(
      'JSON.stringify(window.__atresReduxInspector && window.__atresReduxInspector.clear ? window.__atresReduxInspector.clear() : null)'
    )
      .then(function () {
        return sync();
      })
      .catch(function (error) {
        ui.error = error.message;
        render();
      });
  });
  filterEl.addEventListener('input', renderActions);
  shadow.querySelectorAll('[role="tab"]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      ui.tab = tab.id.replace('tab-', '');
      shadow.querySelectorAll('[role="tab"]').forEach(function (item) {
        item.setAttribute('aria-selected', item === tab ? 'true' : 'false');
      });
      renderDetail();
    });
  });

  var reduxTab = null;
  var panelContent = null;
  var tabBar = null;
  var reduxOpen = false;
  var updatingSelection = false;

  function shadowRoots(root, found) {
    if (!root || !root.querySelectorAll) return found;
    root.querySelectorAll('*').forEach(function (element) {
      if (element.shadowRoot) {
        found.push(element.shadowRoot);
        shadowRoots(element.shadowRoot, found);
      }
    });
    return found;
  }

  function moveSlider() {
    if (!tabBar || !reduxTab) return;
    var header = tabBar.parentElement;
    var slider = header && header.querySelector('.tabbed-pane-tab-slider');
    if (!slider) return;
    var x = reduxTab.offsetLeft - tabBar.offsetLeft + tabBar.scrollLeft;
    slider.classList.add('enabled');
    slider.style.transform = 'translateX(' + x + 'px)';
    slider.style.width = reduxTab.offsetWidth + 'px';
  }

  function markOnlyRedux() {
    if (!tabBar || !reduxTab || !reduxOpen) return;
    updatingSelection = true;
    tabBar.querySelectorAll('.tabbed-pane-header-tab').forEach(function (tab) {
      if (tab === reduxTab) return;
      tab.classList.remove('selected');
      tab.setAttribute('aria-selected', 'false');
      if (tab.tabIndex === 0) tab.tabIndex = -1;
    });
    reduxTab.classList.add('selected');
    reduxTab.setAttribute('aria-selected', 'true');
    reduxTab.tabIndex = 0;
    moveSlider();
    updatingSelection = false;
  }

  function slider() {
    var header = tabBar && tabBar.parentElement;
    return header && header.querySelector('.tabbed-pane-tab-slider');
  }

  function clearSliderInline() {
    var bar = slider();
    if (!bar) return;
    bar.style.transform = '';
    bar.style.width = '';
  }

  function showReduxPanel() {
    if (!panelContent || !reduxTab) return;
    reduxOpen = true;
    markOnlyRedux();
    placePanel();
    requestAnimationFrame(function () {
      if (reduxOpen) markOnlyRedux();
    });
  }

  function hideReduxPanel() {
    reduxOpen = false;
    if (reduxTab) {
      reduxTab.classList.remove('selected');
      reduxTab.setAttribute('aria-selected', 'false');
      if (reduxTab.tabIndex === 0) reduxTab.tabIndex = -1;
    }
    var otherSelected = false;
    if (tabBar) {
      tabBar.querySelectorAll('.tabbed-pane-header-tab').forEach(function (tab) {
        if (tab !== reduxTab && tab.classList.contains('selected')) otherSelected = true;
      });
    }
    if (!otherSelected) clearSliderInline();
    unplacePanel();
  }

  function foreignTab(event) {
    if (!reduxOpen || !reduxTab || reduxTab.contains(event.target)) return;
    var node = event.target;
    if (node && node.nodeType !== 1) node = node.parentElement;
    var tab = node && node.closest && node.closest('.tabbed-pane-header-tab');
    if (!tab || tab === reduxTab) return;
    hideReduxPanel();
  }

  function watchTabSelection() {
    if (!tabBar || tabBar.dataset.atresChiiWatch) return;
    tabBar.dataset.atresChiiWatch = 'true';
    var observer = new MutationObserver(function () {
      if (!reduxOpen || updatingSelection || !reduxTab) return;
      var otherSelected = false;
      tabBar.querySelectorAll('.tabbed-pane-header-tab').forEach(function (tab) {
        if (tab !== reduxTab && tab.classList.contains('selected')) otherSelected = true;
      });
      if (otherSelected) hideReduxPanel();
    });
    observer.observe(tabBar, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  function mountAsTab() {
    var roots = shadowRoots(document, [document]);
    var bar = null;
    var tabs = [];
    roots.forEach(function (root) {
      if (bar) return;
      root.querySelectorAll('.tabbed-pane-header-tabs').forEach(function (candidate) {
        if (bar) return;
        var group = Array.prototype.slice.call(candidate.querySelectorAll('.tabbed-pane-header-tab'));
        var text = group
          .map(function (tab) {
            return tab.textContent || '';
          })
          .join(' ');
        if (/Elements|Console|Sources|Network/.test(text)) {
          bar = candidate;
          tabs = group;
        }
      });
    });
    if (!bar || bar.querySelector('[data-atres-chii-redux-tab]')) return Boolean(bar);

    var root = bar.getRootNode();
    panelContent = root.querySelector && root.querySelector('.tabbed-pane-content');
    if (!panelContent && root.host) {
      panelContent =
        root.host.querySelector('.tabbed-pane-content') ||
        (root.host.shadowRoot && root.host.shadowRoot.querySelector('.tabbed-pane-content'));
    }
    if (!panelContent || panelContent.contains(bar)) return false;

    var sample = tabs[0];
    reduxTab = sample.cloneNode(false);
    reduxTab.classList.remove('selected');
    reduxTab.dataset.atresChiiReduxTab = 'true';
    reduxTab.setAttribute('role', 'tab');
    reduxTab.setAttribute('aria-selected', 'false');
    var title = document.createElement('span');
    title.className = 'tabbed-pane-header-tab-title';
    title.textContent = 'Redux';
    reduxTab.append(title);
    reduxTab.addEventListener('pointerdown', function (event) {
      event.preventDefault();
      event.stopPropagation();
    });
    reduxTab.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      tabs.forEach(function (tab) {
        tab.classList.remove('selected');
      });
      showReduxPanel();
    });
    tabBar = bar;
    watchTabSelection();
    bar.addEventListener('pointerdown', foreignTab, true);
    bar.addEventListener('click', foreignTab, true);
    bar.appendChild(reduxTab);
    panelContent.style.position = panelContent.style.position || 'relative';
    return true;
  }

  var browserColorNames = [
    '--sys-color-cdt-base',
    '--sys-color-cdt-base-container',
    '--sys-color-surface',
    '--sys-color-on-surface',
    '--sys-color-on-surface-subtle',
    '--sys-color-primary',
    '--sys-color-on-primary',
    '--sys-color-tonal-container',
    '--sys-color-on-tonal-container',
    '--sys-color-divider',
    '--sys-color-neutral-outline',
    '--sys-color-neutral-container',
    '--sys-color-error',
    '--sys-color-state-focus-ring',
    '--sys-color-token-subtle',
  ];

  function applyBrowserColors(from) {
    if (!from || !from.ownerDocument) return;
    var style = from.ownerDocument.defaultView.getComputedStyle(from);
    browserColorNames.forEach(function (name) {
      var value = style.getPropertyValue(name);
      if (value && value.trim()) host.style.setProperty(name, value.trim());
    });
  }

  function placePanel() {
    applyBrowserColors(panelContent || document.documentElement);
    host.style.setProperty('position', 'absolute');
    host.style.setProperty('inset', '0');
    host.style.setProperty('display', 'flex', 'important');
    host.style.setProperty('flex-direction', 'column');
    host.style.setProperty('background', 'var(--sys-color-cdt-base-container, Canvas)');
    host.hidden = false;
    if (!panelContent.contains(host)) panelContent.appendChild(host);
  }

  function unplacePanel() {
    host.style.setProperty('display', 'none', 'important');
    host.hidden = true;
    if (host.parentNode) host.parentNode.removeChild(host);
  }

  var tabAttempts = 0;
  var tabTimer = setInterval(function () {
    tabAttempts += 1;
    if (mountAsTab() || tabAttempts > 40) clearInterval(tabTimer);
  }, 250);

  render();
  connect();
  setInterval(function () {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    sync().catch(function (error) {
      ui.error = error.message;
      render();
    });
  }, 800);
})();
