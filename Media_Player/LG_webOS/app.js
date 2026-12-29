'use strict';

function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
(function () {
  const app = document.getElementById('app');
  const storageKey = 'orion.webos.settings';
  const pageSize = 48;
  const settings = readSettings();
  let view;
  let generation = 0;
  let pageRequest = 0;
  let player = null;
  let backPending = false;
  let stopPreview = function () {};
  let stopCardPreview = function () {};
  let trailerStop = function () {};
  let suspendHero = function () {};
  let movingFocus = false;
  let pendingLaunch;
  // What is different on an Android TV; see platform.js of that app. An LG TV plays by itself.
  const platform = window.orionPlatform || {};
  const together = window.orionTogether;
  function setSource(media, address) {
    if (platform.play) platform.play(media, address);else media.src = address;
  }
  function clearSource(media) {
    if (platform.stop) platform.stop(media);
    media.removeAttribute('src');
    media.load();
  }
  function applyTheme(theme) {
    const vars = theme && theme.vars || {};
    const colors = {
      '--orion-background': '--bg-primary',
      '--surface': '--bg-card',
      '--orion-text': '--text-primary',
      '--muted': '--text-secondary',
      '--accent': '--accent'
    };
    Object.keys(colors).forEach(function (name) {
      const value = vars[colors[name]];
      if (value && window.CSS && CSS.supports('color', value)) document.documentElement.style.setProperty(name, value);else document.documentElement.style.removeProperty(name);
    });
  }
  function readSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch (_) {
      return {};
    }
  }
  function saveSettings() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch (_) {/* The current session can run without persistent settings. */}
  }
  function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined && value !== null) node.textContent = String(value);
    return node;
  }
  function button(text, action, key, className) {
    const node = element('button', className, text);
    node.type = 'button';
    node.dataset.focus = key;
    node.addEventListener('click', action);
    return node;
  }
  function field(label, control) {
    const row = element('label', 'field', label);
    row.appendChild(control);
    return row;
  }
  function urlFor(value, withToken) {
    const url = new URL(value, settings.server + '/');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Orion returned an unsupported address.');
    if (withToken) {
      if (url.origin !== settings.server) throw new Error('Orion returned a playback address on another server.');
      if (settings.token) url.searchParams.set('token', settings.token);
    }
    return url.href;
  }
  // Which TV this is, so that watch times can be set for it.
  function deviceId() {
    if (!settings.deviceId) {
      settings.deviceId = Array.from({ length: 24 }, function () {
        return Math.floor(Math.random() * 16).toString(16);
      }).join('');
      saveSettings();
    }
    return settings.deviceId;
  }
  function request(path, options) {
    const opts = options || {};
    const base = opts.server || settings.server;
    const token = opts.token === undefined ? settings.token : opts.token;
    return new Promise(function (resolve, reject) {
      const xhr = new XMLHttpRequest();
      xhr.open(opts.method || 'GET', base + path);
      xhr.timeout = opts.timeout || 15000;
      xhr.setRequestHeader('Accept', 'application/json');
      if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      if (opts.body) xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('X-Orion-Device', deviceId());
      xhr.setRequestHeader('X-Orion-Device-Name', platform.name || 'LG TV');
      xhr.onload = function () {
        let data;
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
        } catch (_) {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);else {
          const error = new Error(data.error || 'Orion returned HTTP ' + xhr.status + '.');
          error.status = xhr.status;
          reject(error);
        }
      };
      xhr.onerror = function () {
        reject(new Error('Could not reach Orion at ' + base + '.'));
      };
      xhr.ontimeout = function () {
        reject(new Error('Orion did not respond in time.'));
      };
      xhr.send(opts.body ? JSON.stringify(opts.body) : null);
    });
  }
  function normalizeServer(input) {
    const raw = input.trim();
    if (!raw) throw new Error('Enter your Orion server address.');
    const url = new URL(raw.indexOf('://') === -1 ? 'http://' + raw : raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Enter the server address and port, for example http://192.168.1.10:3001.');
    }
    if (raw.indexOf('://') === -1 && !url.port) url.port = '3001';
    return url.origin;
  }
  function clearSession() {
    delete settings.token;
    delete settings.profile;
    saveSettings();
  }
  function focus(key, smooth) {
    const keys = Array.from(app.querySelectorAll('[data-focus]'));
    const target = keys.find(function (node) {
      return key && node.dataset.focus === key && !node.disabled;
    }) || keys.find(function (node) {
      return !node.disabled;
    });
    if (target) {
      if (target.closest('.home-shell .top, .home-hero, .home-main:not(.library-main) .home-hero + .shelf')) {
        if (window.scrollY) window.scrollTo(0, 0);
      }
      target.focus({
        preventScroll: true
      });
      if (window.CSS && CSS.supports('scroll-behavior', 'smooth')) {
        target.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: smooth ? 'smooth' : 'auto'
        });
      } else {
        const rect = target.getBoundingClientRect();
        const track = target.closest('.shelf-track');
        if (track) {
          const bounds = track.getBoundingClientRect();
          if (rect.left < bounds.left) track.scrollLeft -= bounds.left - rect.left;else if (rect.right > bounds.right) track.scrollLeft += rect.right - bounds.right;
        }
        if (rect.top < 0) window.scrollBy(0, rect.top);else if (rect.bottom > window.innerHeight) window.scrollBy(0, rect.bottom - window.innerHeight);
      }
      updatePageScrollbar();
    }
  }
  function navItem(nav, title, section, screen, icon) {
    const node = button(title, function () {
      if (view.name === 'home' && screen === 'home') {
        navigate({
          name: 'home',
          focus: 'nav-home'
        }, true);
        return;
      }
      if (view.name === screen && (view.section === section || !view.section && screen === section)) return;
      navigate({
        name: screen,
        section: section,
        title: title
      });
    }, 'nav-' + section);
    if (icon) {
      const symbol = element('img', 'nav-icon');
      symbol.alt = '';
      symbol.src = 'assets/nav-' + icon + '.png';
      if (section === 'search') {
        node.textContent = '';
        node.setAttribute('aria-label', title);
      }
      node.insertBefore(symbol, node.firstChild);
    }
    if (view.section === section || !view.section && view.name === screen && section === screen || section === 'channels' && view.section === 'iptv') node.setAttribute('aria-current', 'page');
    nav.appendChild(node);
  }
  function shell(withNav, home) {
    app.textContent = '';
    const layout = element('div', home ? 'shell home-shell' : 'shell');
    const top = element('header', 'top');
    const brand = element('img', 'brand');
    brand.src = 'assets/wordmark.png';
    brand.alt = 'Orion';
    top.appendChild(brand);
    if (withNav) {
      const nav = element('nav', 'nav');
      nav.setAttribute('aria-label', 'Orion sections');
      const indicator = element('span', 'nav-indicator');
      nav.appendChild(indicator);
      navItem(nav, 'Home', 'home', 'home', 'home');
      navItem(nav, 'TV Shows', 'tvShows', 'browse', 'tv');
      navItem(nav, 'Movies', 'movies', 'browse', 'movies');
      navItem(nav, 'Music', 'music', 'browse', 'music');
      navItem(nav, 'Live TV', 'channels', 'browse', 'live');
      navItem(nav, 'Music Videos', 'musicVideos', 'browse', 'videos');
      navItem(nav, 'Collections', 'collections', 'browse');
      navItem(nav, 'Search', 'search', 'search', 'search');
      if (together) navItem(nav, 'Together', 'together', 'together');
      navItem(nav, 'Settings', 'settings', 'settings');
      top.appendChild(nav);
      function highlight() {
        const focused = nav.contains(document.activeElement) ? document.activeElement : nav.querySelector('[aria-current="page"]');
        indicator.style.opacity = focused ? '1' : '0';
        if (!focused) return;
        indicator.style.width = focused.offsetWidth + 'px';
        indicator.style.transform = 'translateX(' + focused.offsetLeft + 'px)';
      }
      if (newerApp) requestAnimationFrame(markUpdate);
      nav.addEventListener('focusin', highlight);
      nav.addEventListener('focusout', function () {
        requestAnimationFrame(highlight);
      });
      requestAnimationFrame(highlight);
    }
    layout.appendChild(top);
    const main = element('main', home ? 'home-main' : '');
    layout.appendChild(main);
    if (home) {
      const scrollbar = element('div', 'page-scrollbar');
      scrollbar.setAttribute('aria-hidden', 'true');
      scrollbar.hidden = true;
      scrollbar.appendChild(element('span'));
      layout.appendChild(scrollbar);
    }
    app.appendChild(layout);
    return main;
  }
  function updatePageScrollbar() {
    const bar = app.querySelector('.page-scrollbar');
    if (!bar) return;
    const height = document.documentElement.scrollHeight;
    const overflow = height - window.innerHeight;
    bar.hidden = overflow <= 0;
    if (bar.hidden) return;
    const ratio = Math.max(.1, window.innerHeight / height);
    const scroll = Math.max(0, Math.min(1, window.scrollY / overflow));
    bar.firstChild.style.height = ratio * 100 + '%';
    bar.firstChild.style.top = (1 - ratio) * scroll * 100 + '%';
  }
  function showSearch() {
    const main = shell(true);
    heading(main, 'Search', true);
    const current = view;
    const ticket = generation;
    let latestSearch = 0;
    const form = element('form', 'actions search-form');
    const input = element('input');
    input.type = 'search';
    input.dataset.focus = 'search-query';
    input.setAttribute('aria-label', 'Search your Orion library');
    input.placeholder = 'Search your Orion library';
    input.value = current.query || '';
    form.appendChild(input);
    const submit = button('Search', function () {}, 'search-submit', 'primary');
    submit.type = 'submit';
    form.appendChild(submit);
    main.appendChild(form);
    const notice = status(main);
    const grid = element('div', 'grid');
    main.appendChild(grid);
    function search(_x) {
      return _search.apply(this, arguments);
    }
    function _search() {
      _search = _asyncToGenerator(function* (restore) {
        const sequence = ++latestSearch;
        const query = input.value.trim();
        if (!query) {
          notice.textContent = '';
          grid.textContent = '';
          return;
        }
        current.query = query;
        history.replaceState(current, '');
        grid.textContent = '';
        notice.textContent = 'Searching…';
        try {
          const result = yield request('/api/roku/search?query=' + encodeURIComponent(query));
          if (ticket !== generation || sequence !== latestSearch) return;
          const items = Array.isArray(result.items) ? result.items : [];
          items.forEach(function (item, index) {
            addCard(grid, item, 'search-result-' + index, undefined, items);
          });
          notice.textContent = items.length ? '' : 'No results for ' + query + '.';
          focus(restore || (items.length ? 'search-result-0' : 'search-query'));
        } catch (error) {
          if (ticket !== generation || sequence !== latestSearch) return;
          if (error.status === 404) notice.textContent = 'This Orion Server version does not offer TV search.';else reconnect(error, notice);
        }
      });
      return _search.apply(this, arguments);
    }
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      search();
    });
    // The Magic Remote mic types a whole phrase into the box at once: search right away, no button to press.
    let typedLength = input.value.length;
    input.addEventListener('input', function () {
      const spoken = input.value.length - typedLength > 2;
      typedLength = input.value.length;
      if (spoken) search();
    });
    if (input.value) search(current.focus);else focus('search-query');
  }
  /** This app's own version, from the file that came with it; '' when it cannot be read. */
  const ownVersion = new Promise(function (resolve) {
    try {
      const file = new XMLHttpRequest();
      file.open('GET', 'appinfo.json');
      file.onload = function () {
        try { resolve(JSON.parse(file.responseText).version || ''); } catch (_) { resolve(''); }
      };
      file.onerror = function () { resolve(''); };
      file.send();
    } catch (_) { resolve(''); }
  });
  function isNewer(a, b) {
    const left = a.split('.').map(Number), right = b.split('.').map(Number);
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] > right[i];
    return false;
  }
  /** Asks this Orion for the newest version of the app; '' when this is the newest, or the server knows none. */
  let newerApp = '';
  function lookForUpdate() {
    if (!settings.server || !settings.token) return;
    Promise.all([ownVersion, request('/api/apps/newest')]).then(function (found) {
      const newest = found[1] && found[1][platform.app || 'lg'];
      newerApp = found[0] && newest && isNewer(newest, found[0]) ? newest : '';
      markUpdate();
      if (!newerApp || settings.toldVersion === newerApp) return;
      settings.toldVersion = newerApp;
      saveSettings();
      const word = element('p', 'app-update', 'Orion ' + newerApp + ' for this TV is available. See Settings.');
      word.setAttribute('role', 'status');
      document.body.appendChild(word);
      setTimeout(function () { word.remove(); }, 12000);
    }).catch(function () {/* An older server knows no versions. */});
  }
  function markUpdate() {
    const button = app.querySelector('.nav [data-focus="nav-settings"]');
    if (button && newerApp) button.classList.add('has-update');
  }
  function howToUpdate() {
    return ['googletv', 'firetv'].includes(platform.app)
      ? 'Open an app such as Downloader on this TV and enter ' + settings.server.replace(/^http:\/\//, '') + '/get/' + platform.app
      : 'Ask the owner of this Orion to put it on this TV.';
  }
  function status(parent, initial) {
    const node = element('p', 'notice', initial || '');
    node.setAttribute('role', 'status');
    parent.appendChild(node);
    return node;
  }
  function panel(parent, title) {
    const block = element('section', 'panel');
    block.appendChild(element('h1', '', title));
    parent.appendChild(block);
    return block;
  }
  function reconnect(error, notice) {
    if (error.status === 401 && settings.token) {
      clearSession();
      navigate({
        name: 'profiles',
        message: 'Your Orion session expired. Sign in again.'
      }, true);
    } else {
      notice.textContent = error.message;
    }
  }
  function showSetup() {
    const form = element('form');
    panel(shell(false), 'Connect to Orion').appendChild(form);
    const address = element('input');
    address.type = 'text';
    address.dataset.focus = 'address';
    address.spellcheck = false;
    address.autocapitalize = 'none';
    address.placeholder = 'http://192.168.1.10:3001';
    address.value = settings.server || '';
    form.appendChild(field('Server address', address));
    const actions = element('div', 'actions');
    const connect = button('Connect', function () {}, 'connect', 'primary');
    connect.type = 'submit';
    actions.appendChild(connect);
    if (settings.token) actions.appendChild(button('Cancel', goBack, 'cancel'));
    form.appendChild(actions);
    const notice = status(form);
    const ticket = generation;
    form.addEventListener('submit', /*#__PURE__*/function () {
      var _ref = _asyncToGenerator(function* (event) {
        event.preventDefault();
        if (connect.disabled) return;
        connect.disabled = true;
        notice.textContent = 'Connecting…';
        try {
          const server = normalizeServer(address.value);
          const profiles = yield request('/api/users', {
            server: server,
            token: ''
          });
          if (ticket !== generation) return;
          if (!Array.isArray(profiles.users)) throw new Error('This address did not return Orion profiles.');
          if (server !== settings.server) clearSession();
          settings.server = server;
          saveSettings();
          navigate(settings.token ? {
            name: 'home'
          } : {
            name: 'profiles'
          }, true);
        } catch (error) {
          notice.textContent = error.message;
        } finally {
          connect.disabled = false;
        }
      });
      return function (_x2) {
        return _ref.apply(this, arguments);
      };
    }());
    focus(view.focus || 'address');
  }
  function showProfiles() {
    return _showProfiles.apply(this, arguments);
  }
  function _showProfiles() {
    _showProfiles = _asyncToGenerator(function* () {
      const block = panel(shell(false), 'Choose a profile');
      const notice = status(block, view.message || 'Loading profiles…');
      const buttons = element('div', 'actions');
      block.appendChild(buttons);
      const serverButton = button('Change server', function () {
        navigate({
          name: 'setup'
        });
      }, 'server');
      block.appendChild(serverButton);
      const ticket = generation;
      try {
        const data = yield request('/api/users', {
          token: ''
        });
        if (ticket !== generation) return;
        const users = Array.isArray(data.users) ? data.users : [];
        notice.textContent = view.message || (users.length ? '' : 'Type your Orion name to sign in.');
        if (!users.length) {      // away from home Orion shows no names
          const form = element('form');
          const name = element('input');
          name.dataset.focus = 'name';
          name.autocomplete = 'off';
          form.appendChild(field('Name', name));
          const next = button('Next', function () {}, 'next', 'primary');
          next.type = 'submit';
          form.appendChild(next);
          form.addEventListener('submit', function (event) {
            event.preventDefault();
            if (name.value.trim()) navigate({
              name: 'login',
              user: name.value.trim()
            });
          });
          block.insertBefore(form, serverButton);
          focus('name');
          return;
        }
        users.forEach(function (user) {
          buttons.appendChild(button(user.name, function () {
            navigate({
              name: 'login',
              user: user.name
            });
          }, 'user-' + user.id));
        });
        focus(view.focus || users[0] && 'user-' + users[0].id);
      } catch (error) {
        notice.textContent = error.message;
        buttons.appendChild(button('Retry', showProfiles, 'retry'));
        focus('retry');
      }
    });
    return _showProfiles.apply(this, arguments);
  }
  function showLogin() {
    const form = element('form');
    panel(shell(false), 'Sign in as ' + view.user).appendChild(form);
    const name = view.user;
    const pin = element('input');
    pin.type = 'password';
    pin.dataset.focus = 'pin';
    pin.autocomplete = 'off';
    form.appendChild(field('PIN or password', pin));
    const actions = element('div', 'actions');
    const signIn = button('Sign in', function () {}, 'sign-in', 'primary');
    signIn.type = 'submit';
    actions.appendChild(signIn);
    actions.appendChild(button('Back', goBack, 'back'));
    form.appendChild(actions);
    const notice = status(form);
    const ticket = generation;
    form.addEventListener('submit', /*#__PURE__*/function () {
      var _ref2 = _asyncToGenerator(function* (event) {
        event.preventDefault();
        if (!pin.value || signIn.disabled) return;
        signIn.disabled = true;
        notice.textContent = 'Signing in…';
        try {
          const result = yield request('/api/auth/login', {
            method: 'POST',
            token: '',
            body: {
              name: name,
              pin: pin.value
            }
          });
          if (ticket !== generation) return;
          if (!result.token) throw new Error('Orion did not return a session.');
          settings.token = result.token;
          settings.profile = result.user && result.user.name || name;
          saveSettings();
          navigate({
            name: 'home'
          }, true);
          openPendingLaunch();
        } catch (error) {
          notice.textContent = error.message;
        } finally {
          signIn.disabled = false;
        }
      });
      return function (_x3) {
        return _ref2.apply(this, arguments);
      };
    }());
    focus('pin');
  }
  function artwork(item) {
    const image = item.backdrop || item.thumbnail || item.poster || item.logo;
    if (!image || typeof image !== 'string') return null;
    try {
      if (/^https:\/\/image\.tmdb\.org\//.test(image)) {
        return urlFor('/api/poster?u=' + encodeURIComponent(image), true);
      }
      if (/^(?:[a-z]:[\\/]|\\\\|\/mnt\/|\/media\/|\/var\/)/i.test(image)) {
        const width = image === item.backdrop ? '' : '&w=300';
        return urlFor('/api/localimage?path=' + encodeURIComponent(image) + width, true);
      }
      if (image.indexOf('/api/') === 0) return urlFor(image, true);
      return urlFor(image, false);
    } catch (_) {
      return null;
    }
  }
  function openItem(item, kind, queue) {
    if (item.kind === 'show') {
      navigate({
        name: 'episodes',
        title: item.title,
        show: item.showName || item.title,
        item: item
      });
    } else if (['collection', 'genre', 'section'].indexOf(item.kind) !== -1 && item.section) {
      navigate({
        name: 'browse',
        title: item.title,
        section: item.section,
        nested: true
      });
    } else if (item.id) {
      const next = {
        name: 'player',
        title: item.title,
        id: item.id,
        kind: kind || item.kind
      };
      if (next.kind === 'music') {
        next.item = item;
        next.queue = (queue || [item]).filter(function (entry) {
          return entry.kind === 'music';
        });
      }
      navigate(next);
    }
  }
  function addCard(grid, item, key, kind, queue) {
    const cover = grid.classList.contains('shelf-track');
    const node = button('', function () {
      openItem(item, kind, queue);
    }, key, 'card');
    node.setAttribute('aria-label', item.title || 'Untitled');
    const thumb = element('span', 'thumbnail');
    const fallback = element('span', 'fallback', cover ? item.title : item.kind === 'genre' ? 'Category' : 'Orion');
    thumb.appendChild(fallback);
    const coverArt = item.thumbnail || item.poster;
    const source = cover && coverArt ? artwork({
      thumbnail: coverArt
    }) : artwork(item);
    if (source) {
      const image = element('img', item.backdrop ? '' : 'poster');
      image.loading = 'lazy';
      image.decoding = 'async';
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', function () {
        if (!cover && item.backdrop && item.thumbnail && !image.dataset.fallback) {
          image.dataset.fallback = 'yes';
          const alternative = artwork({
            thumbnail: item.thumbnail
          });
          if (alternative) {
            image.className = 'poster';
            image.src = alternative;
            return;
          }
        }
        image.remove();
      });
      if (cover) {
        node.classList.add('has-cover');
        fallback.hidden = true;
        image.addEventListener('error', function () {
          node.classList.remove('has-cover');
          fallback.hidden = false;
        });
      }
      image.src = source;
      thumb.appendChild(image);
    }
    node.appendChild(thumb);
    node.appendChild(element('span', 'card-title', item.title || 'Untitled'));
    node.appendChild(element('span', 'card-meta', [item.subtitle || item.group, item.rating].filter(Boolean).join(' · ')));
    if (item.kind === 'show' || item.section === 'movies' || item.kind === 'movie') {
      node.addEventListener('focus', function () {
        if (movingFocus) showCardPreview(node, item);
      });
    }
    grid.appendChild(node);
    return node;
  }
  function heading(parent, title, back) {
    const row = element('div', 'heading');
    if (back) row.appendChild(button('Back', goBack, 'back'));
    row.appendChild(element('h1', '', title));
    parent.appendChild(row);
  }
  function trailerRequest(item) {
    const show = item.kind === 'show';
    const id = show ? item.showName || item.title : item.id;
    return request('/api/' + (show ? 'tv-trailers/' : 'trailers/') + encodeURIComponent(id) + '?cachedOnly=1', {
      timeout: 4500
    });
  }
  function showCardPreview(anchor, item) {
    stopCardPreview();
    const popup = element('aside', 'card-preview');
    const frame = element('div', 'card-preview-art');
    const source = artwork(item);
    if (source) {
      const image = element('img');
      image.alt = '';
      image.src = source;
      frame.appendChild(image);
    }
    const copy = element('div', 'card-preview-copy');
    copy.appendChild(element('strong', '', item.title));
    copy.appendChild(element('p', 'muted', [item.subtitle || item.year, item.rating].filter(Boolean).join(' · ')));
    if (item.description) copy.appendChild(element('p', '', item.description));
    popup.appendChild(frame);
    popup.appendChild(copy);
    document.body.appendChild(popup);
    anchor.classList.add('card-previewing');
    function position() {
      const rect = anchor.getBoundingClientRect();
      const width = popup.offsetWidth;
      const height = popup.offsetHeight;
      popup.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, (rect.left + rect.right - width) / 2)) + 'px';
      popup.style.top = (rect.top >= height + 16 ? rect.top - height - 8 : Math.max(8, Math.min(window.innerHeight - height - 8, rect.bottom + 8))) + 'px';
    }
    position();
    let playingVideo;
    let ownsAudio = false;
    let closed = false;
    const closeTimer = setTimeout(close, 5000);
    const startTimer = setTimeout(/*#__PURE__*/_asyncToGenerator(function* () {
      try {
        const result = yield trailerRequest(item);
        if (closed || document.activeElement !== anchor || document.hidden) return;
        const clip = (result.trailers || []).find(function (trailer) {
          return trailer.url;
        });
        if (!clip) return;
        const url = urlFor(clip.url, true);
        playingVideo = element('video');
        playingVideo.playsInline = true;
        playingVideo.hidden = true;
        playingVideo.muted = settings.previewMuted === true;
        playingVideo.addEventListener('playing', function () {
          if (closed) return;
          clearTimeout(closeTimer);
          playingVideo.hidden = false;
        });
        playingVideo.addEventListener('ended', close);
        playingVideo.addEventListener('error', close);
        frame.appendChild(playingVideo);
        ownsAudio = true;
        suspendHero(true);
        playingVideo.src = url;
        yield playingVideo.play();
      } catch (_) {
        if (ownsAudio) close();
      }
    }), 2000);
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(closeTimer);
      clearTimeout(startTimer);
      anchor.removeEventListener('blur', close);
      window.removeEventListener('scroll', position, true);
      anchor.classList.remove('card-previewing');
      if (playingVideo) {
        playingVideo.pause();
        playingVideo.removeAttribute('src');
        playingVideo.load();
      }
      popup.remove();
      if (ownsAudio) suspendHero(false);
      stopCardPreview = function () {};
    }
    anchor.addEventListener('blur', close);
    window.addEventListener('scroll', position, true);
    stopCardPreview = close;
  }
  function startPreview(hero, items, ticket, titleDetails, musicHeading) {
    const titles = items.filter(function (item) {
      return item && (item.kind === 'show' ? item.showName || item.title : item.id);
    });
    if (!titles.length) return;
    for (let index = titles.length - 1; index > 0; index--) {
      const swap = Math.floor(Math.random() * (index + 1));
      [titles[index], titles[swap]] = [titles[swap], titles[index]];
    }
    const media = element('video');
    media.preload = 'none';
    media.playsInline = true;
    media.hidden = true;
    const backdrop = element('div', 'hero-backdrop');
    hero.appendChild(backdrop);
    hero.appendChild(media);
    const copy = element('div', 'hero-copy');
    const eyebrow = element('p', 'hero-eyebrow');
    const title = element('h2');
    const meta = element('p', 'muted');
    const description = element('p', 'hero-description');
    const message = element('p', 'notice');
    message.setAttribute('role', 'status');
    let selected = titles[0];
    let cursor = 0;
    let timer;
    let loading = false;
    let stopped = false;
    let suspended = false;
    let visible = true;
    let muted = settings.previewMuted === true;
    const play = button('Play', /*#__PURE__*/_asyncToGenerator(function* () {
      const item = selected;
      if (item.kind !== 'show') {
        openItem(item, undefined, items);
        return;
      }
      if (play.disabled) return;
      play.disabled = true;
      try {
        const result = yield request('/api/roku/episodes?showName=' + encodeURIComponent(item.showName || item.title));
        if (stopped || ticket !== generation) return;
        const episode = (result.items || [])[0];
        if (episode) openItem(episode);else message.textContent = 'No episodes available.';
      } catch (error) {
        if (!stopped && ticket === generation) reconnect(error, message);
      } finally {
        play.disabled = false;
      }
    }), 'hero-play', 'primary');
    const details = button('Details', function () {
      if (selected.kind === 'show') openItem(selected);else navigate({
        name: 'details',
        item: selected
      });
    }, 'hero-title');
    const sound = button(muted ? 'Unmute trailer' : 'Mute trailer', function () {
      muted = !muted;
      settings.previewMuted = muted;
      saveSettings();
      media.muted = muted;
      sound.textContent = muted ? 'Unmute trailer' : 'Mute trailer';
      if (media.getAttribute('src') && media.paused) playPreview();
    }, 'hero-sound');
    const actions = element('div', 'actions');
    actions.appendChild(play);
    if (!titleDetails && !musicHeading) actions.appendChild(details);
    if (!musicHeading) actions.appendChild(sound);
    copy.appendChild(eyebrow);
    copy.appendChild(title);
    copy.appendChild(meta);
    if (titleDetails) copy.appendChild(description);
    copy.appendChild(actions);
    copy.appendChild(message);
    hero.appendChild(copy);
    function showTitle(item) {
      selected = item;
      eyebrow.textContent = musicHeading || (item.kind === 'show' ? 'TV Shows' : 'Movies');
      title.textContent = item.title;
      meta.textContent = [item.subtitle, item.rating].filter(Boolean).join(' · ');
      if (titleDetails) description.textContent = item.description || '';
      message.textContent = '';
      const image = artwork(item);
      backdrop.style.backgroundImage = image ? 'url(' + JSON.stringify(image) + ')' : '';
    }
    if (musicHeading) {
      showTitle(selected);
      hero.hidden = false;
      return;
    }
    function isVisible() {
      return !suspended && !document.hidden && window.scrollY < window.innerHeight * 0.25;
    }
    function schedule(delay) {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(next, delay);
    }
    function playPreview() {
      const source = media.getAttribute('src');
      if (!source || !isVisible()) return;
      const attempt = media.play();
      if (attempt) attempt.catch(function (error) {
        if (stopped || ticket !== generation || source !== media.getAttribute('src') || !isVisible()) return;
        if (error.name === 'NotAllowedError' && !media.muted) {
          media.muted = true;
          muted = true;
          sound.textContent = 'Unmute trailer';
          playPreview();
        }
      });
    }
    function next() {
      return _next2.apply(this, arguments);
    }
    function _next2() {
      _next2 = _asyncToGenerator(function* () {
        if (stopped || loading || ticket !== generation || !isVisible()) return;
        loading = true;
        media.hidden = true;
        media.removeAttribute('src');
        media.load();
        const item = titles[cursor++ % titles.length];
        try {
          const result = yield trailerRequest(item);
          if (stopped || ticket !== generation) return;
          const trailer = (result.trailers || []).find(function (entry) {
            return entry.url;
          });
          if (!trailer || !isVisible()) {
            if (titles.length > 1 && !trailer) schedule(1200);
            return;
          }
          showTitle(item);
          media.muted = muted;
          media.src = urlFor(trailer.url, true);
          schedule(25000);
          playPreview();
        } catch (_) {
          if (ticket === generation && titles.length > 1) schedule(2500);
        } finally {
          loading = false;
        }
      });
      return _next2.apply(this, arguments);
    }
    function onVisibility() {
      const nextVisible = isVisible();
      if (nextVisible === visible) return;
      visible = nextVisible;
      if (!visible) {
        media.pause();
        clearTimeout(timer);
      } else schedule(10000);
    }
    function onActivity() {
      if (visible && !loading && !media.getAttribute('src')) schedule(10000);
    }
    media.addEventListener('playing', function () {
      if (stopped) return;
      media.hidden = false;
      if (titles.length > 1) schedule(90000);else clearTimeout(timer);
    });
    media.addEventListener('ended', function () {
      media.hidden = true;
      if (titles.length > 1) schedule(1000);
    });
    media.addEventListener('error', function () {
      media.hidden = true;
      if (titles.length > 1) schedule(2000);
    });
    window.addEventListener('scroll', onVisibility);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('keydown', onActivity);
    document.addEventListener('pointermove', onActivity);
    suspendHero = function (value) {
      suspended = value;
      onVisibility();
    };
    stopPreview = function () {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('scroll', onVisibility);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('keydown', onActivity);
      document.removeEventListener('pointermove', onActivity);
      media.pause();
      media.removeAttribute('src');
      media.load();
      suspendHero = function () {};
      stopPreview = function () {};
    };
    showTitle(selected);
    hero.hidden = false;
    visible = isVisible();
    if (visible) schedule(10000);
  }
  function showHome() {
    return _showHome.apply(this, arguments);
  }
  function _showHome() {
    _showHome = _asyncToGenerator(function* () {
      const main = shell(true, true);
      main.setAttribute('aria-label', 'Home');
      const notice = status(main, 'Loading your library…');
      const ticket = generation;
      try {
        const data = yield request('/api/roku/catalog?home=1');
        if (ticket !== generation) return;
        const configured = data.home && Array.isArray(data.home.rows);
        const rows = (configured ? data.home.rows : data.rows || []).filter(function (row) {
          return row.kind !== 'theme' && Array.isArray(row.items) && row.items.length;
        });
        notice.textContent = rows.length ? '' : 'No Home sections to display.';
        const hero = element('section', 'home-hero');
        hero.hidden = true;
        main.appendChild(hero);
        rows.forEach(function (row) {
          const shelf = element('section', 'shelf');
          const header = element('div', 'shelf-head');
          const rowTitle = typeof row.title === 'string' && row.title.trim() ? row.title.split(' · ')[0] : 'Library';
          header.appendChild(element('h2', '', rowTitle));
          shelf.appendChild(header);
          const track = element('div', 'shelf-track');
          row.items.forEach(function (item, index) {
            addCard(track, item, row.id + '-' + index, undefined, row.items);
          });
          if (row.section) {
            addCard(track, {
              title: 'Browse All',
              kind: 'section',
              section: row.section
            }, 'shelf-' + row.id);
          }
          shelf.appendChild(track);
          main.appendChild(shelf);
        });
        if (!configured || data.home.trailerEnabled !== false) {
          const previewItems = rows.filter(function (row) {
            return row.section === 'movies' || row.section === 'tvShows';
          }).reduce(function (items, row) {
            return items.concat(row.items);
          }, []);
          startPreview(hero, previewItems, ticket, false);
        }
        focus(view.focus || (rows[0] ? rows[0].id + '-0' : 'nav-home'));
      } catch (error) {
        if (ticket !== generation) return;
        reconnect(error, notice);
        if (settings.token) {
          main.appendChild(button('Retry', showHome, 'retry'));
          focus('retry');
        }
      }
    });
    return _showHome.apply(this, arguments);
  }
  function showDetails() {
    const item = view.item;
    const main = shell(true, true);
    main.classList.add('library-main');
    main.setAttribute('aria-label', item.title);
    heading(main, item.title, true);
    const hero = element('section', 'home-hero');
    main.appendChild(hero);
    startPreview(hero, [item], generation, true);
    focus(view.focus || 'hero-play');
  }
  function showBrowse() {
    return _showBrowse.apply(this, arguments);
  }
  function _showBrowse() {
    _showBrowse = _asyncToGenerator(function* () {
      const current = view;
      const titleDetails = current.name === 'episodes';
      const hub = /^(movies|tvShows|music|musicVideos)$/.test(current.section || '');
      const musicHeading = /^(music|musicVideos)$/.test(current.section || '') ? current.title : '';
      const hasPreview = hub || titleDetails || /^genre:(movies|tvShows):/.test(current.section || '');
      const main = shell(true, hasPreview);
      if (hasPreview) main.classList.add('library-main');
      main.setAttribute('aria-label', current.title);
      if (!hasPreview || current.nested || titleDetails) heading(main, current.title, current.nested || titleDetails);
      const ticket = generation;
      const isLive = current.section === 'channels' || current.section === 'iptv';
      if (isLive) {
        const tabs = element('div', 'actions');
        [['Orion Channels', 'channels'], ['IPTV', 'iptv']].forEach(function (tab) {
          const choice = button(tab[0], function () {
            if (current.section !== tab[1]) navigate({
              name: 'browse',
              section: tab[1],
              title: 'Live TV'
            }, true);
          }, 'live-' + tab[1], current.section === tab[1] ? 'primary' : '');
          tabs.appendChild(choice);
        });
        main.appendChild(tabs);
      }
      if (current.section === 'channels') {
        showGuide(main, current, ticket);
        return;
      }
      const notice = status(main, 'Loading…');
      const hero = element('section', 'home-hero');
      hero.hidden = true;
      if (hasPreview) main.appendChild(hero);
      const grid = element('div', hub ? 'shelf-track' : 'grid');
      const pagination = element('div', 'actions');
      if (hub) {
        const library = element('section', 'shelf');
        const header = element('div', 'shelf-head');
        header.appendChild(element('h2', '', 'Library'));
        library.appendChild(header);
        library.appendChild(grid);
        main.appendChild(library);
        if (current.section !== 'musicVideos') {
          request('/api/roku/browse?limit=100&section=genres:' + current.section).then(function (data) {
            if (ticket !== generation || !Array.isArray(data.items) || !data.items.length) return;
            const shelf = element('section', 'shelf');
            const categoryHeader = element('div', 'shelf-head');
            categoryHeader.appendChild(element('h2', '', 'Genres'));
            shelf.appendChild(categoryHeader);
            const categories = element('div', 'shelf-track');
            data.items.forEach(function (item, index) {
              addCard(categories, item, 'genre-' + index);
            });
            shelf.appendChild(categories);
            main.appendChild(shelf);
          }).catch(function () {});
        }
      } else main.appendChild(grid);
      main.appendChild(pagination);
      let episodes = null;
      function load(_x7, _x8) {
        return _load2.apply(this, arguments);
      }
      function _load2() {
        _load2 = _asyncToGenerator(function* (page, restore) {
          const requestNumber = ++pageRequest;
          notice.textContent = 'Loading…';
          try {
            let data;
            const paging = 'page=' + page + '&limit=' + pageSize;
            if (current.name === 'episodes') {
              if (!episodes) {
                const response = yield request('/api/roku/episodes?showName=' + encodeURIComponent(current.show));
                episodes = response.items || [];
              }
              data = {
                items: episodes.slice(page * pageSize, (page + 1) * pageSize),
                total: episodes.length
              };
            } else if (current.section === 'iptv') {
              data = yield request('/api/roku/iptv?' + paging);
            } else {
              data = yield request('/api/roku/browse?section=' + encodeURIComponent(current.section) + '&' + paging);
            }
            if (ticket !== generation || requestNumber !== pageRequest) return;
            current.page = page;
            history.replaceState(current, '');
            grid.textContent = '';
            pagination.textContent = '';
            const items = data.items || [];
            notice.textContent = items.length ? '' : 'There are no titles in this section.';
            if (hasPreview) {
              stopPreview();
              hero.textContent = '';
              hero.hidden = true;
              const candidates = titleDetails && items.length ? [current.item || {
                kind: 'show',
                showName: current.show,
                title: current.title
              }] : items;
              startPreview(hero, candidates, ticket, titleDetails, musicHeading);
            }
            const kind = isLive ? current.section : undefined;
            items.forEach(function (item, index) {
              addCard(grid, item, 'item-' + index, kind, items);
            });
            if (page) pagination.appendChild(button('Previous page', function () {
              load(page - 1);
            }, 'previous'));
            if ((page + 1) * pageSize < data.total) {
              pagination.appendChild(button('Next page', function () {
                load(page + 1);
              }, 'next'));
            }
            focus(restore || (items.length ? hasPreview && !hero.hidden ? 'hero-play' : 'item-0' : isLive ? 'live-' + current.section : 'back'));
          } catch (error) {
            if (ticket !== generation || requestNumber !== pageRequest) return;
            reconnect(error, notice);
            if (settings.token) {
              pagination.textContent = '';
              pagination.appendChild(button('Retry', function () {
                load(page);
              }, 'retry'));
              focus('retry');
            }
          }
        });
        return _load2.apply(this, arguments);
      }
      yield load(view.page || 0, view.focus);
    });
    return _showBrowse.apply(this, arguments);
  }
  function showGuide(main, current, ticket) {
    const halfHour = 30 * 60000;
    const duration = 4 * halfHour;
    const actions = element('div', 'actions guide-actions');
    const timeLabel = element('span', 'muted');
    const notice = status(main);
    const grid = element('section', 'guide');
    grid.setAttribute('aria-label', 'Orion channel schedule');
    const format = new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit'
    });
    const startNow = function () {
      return Math.floor(Date.now() / halfHour) * halfHour;
    };
    let from = current.guideFrom || startNow();
    const earlier = button('Earlier', function () {
      load(from - duration, 'guide-earlier');
    }, 'guide-earlier');
    const now = button('Now', function () {
      load(startNow(), 'guide-now');
    }, 'guide-now');
    const later = button('Later', function () {
      load(from + duration, 'guide-later');
    }, 'guide-later');
    [earlier, now, later, timeLabel].forEach(function (node) {
      actions.appendChild(node);
    });
    main.insertBefore(actions, notice);
    main.appendChild(grid);
    const channels = request('/api/sf/channels?light=1').catch(function () {
      return [];
    });
    function renderRow(entry, row, to) {
      const channel = entry.channel;
      const rowNode = element('div', 'guide-row');
      const name = [channel.num, channel.name].filter(Boolean).join(' ');
      const tune = function () {
        openItem({
          id: channel.id,
          title: channel.name
        }, 'channels');
      };
      const station = button('', tune, 'guide-station-' + channel.id, 'guide-station');
      const logo = artwork({
        logo: channel.logo
      });
      if (logo) {
        const image = element('img');
        image.alt = '';
        image.loading = 'lazy';
        image.src = logo;
        image.addEventListener('error', function () {
          image.remove();
        });
        station.appendChild(image);
      }
      station.appendChild(element('span', '', name));
      station.dataset.guideRow = row;
      rowNode.appendChild(station);
      const timeline = element('div', 'guide-timeline');
      const programs = Array.isArray(entry.programs) ? entry.programs.slice() : [];
      programs.sort(function (left, right) {
        return Number(left.start) - Number(right.start);
      });
      let cursor = from;
      let index = 0;
      function slot(start, end, title, program) {
        const key = 'guide-program-' + channel.id + '-' + index++;
        const label = program ? title : channel.name;
        const cell = button(title, tune, key, 'guide-program' + (program ? '' : ' guide-empty'));
        cell.dataset.guideRow = row;
        cell.dataset.guideStart = start;
        cell.dataset.guideEnd = end;
        cell.title = label;
        cell.setAttribute('aria-label', label + ', ' + format.format(start) + '. Tune to ' + channel.name);
        cell.style.left = (start - from) / duration * 100 + '%';
        cell.style.width = (end - start) / duration * 100 + '%';
        if (program && start <= Date.now() && Date.now() < end) cell.classList.add('guide-current');
        timeline.appendChild(cell);
      }
      programs.forEach(function (program) {
        const start = Math.max(cursor, Number(program.start));
        const end = Math.min(to, Number(program.end || program.stop));
        if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return;
        if (start > cursor) slot(cursor, start, 'No listing', false);
        const title = String(program.title || channel.name).replace(/^(?:🔴|ðŸ”´)\s*/u, '');
        slot(start, end, title || channel.name, true);
        cursor = end;
      });
      if (cursor < to) slot(cursor, to, 'No listing', false);
      rowNode.appendChild(timeline);
      grid.appendChild(rowNode);
    }
    function load(_x4, _x5) {
      return _load.apply(this, arguments);
    }
    function _load() {
      _load = _asyncToGenerator(function* (start, restore) {
        const sequence = ++pageRequest;
        const to = start + duration;
        let scheduleAvailable = true;
        notice.textContent = 'Loading schedule…';
        try {
          const results = yield Promise.all([channels, request('/api/sf/schedule?from=' + start + '&to=' + to).catch(function (error) {
            if (error.status === 401) throw error;
            scheduleAvailable = false;
            return [];
          })]);
          if (ticket !== generation || sequence !== pageRequest) return;
          const entries = new Map();
          if (Array.isArray(results[1])) results[1].forEach(function (entry) {
            if (entry.channel && entry.channel.id) entries.set(entry.channel.id, entry);
          });
          if (Array.isArray(results[0])) results[0].forEach(function (channel) {
            if (!channel.id || channel.active === false || entries.has(channel.id)) return;
            let programs = channel.guideJson;
            if (typeof programs === 'string') {
              try {
                programs = JSON.parse(programs);
              } catch (_) {
                programs = [];
              }
            }
            entries.set(channel.id, {
              channel: channel,
              programs: programs
            });
          });
          const rows = Array.from(entries.values()).sort(function (left, right) {
            return (Number(left.channel.num) || Infinity) - (Number(right.channel.num) || Infinity) || left.channel.name.localeCompare(right.channel.name);
          });
          from = start;
          current.guideFrom = from;
          history.replaceState(current, '');
          grid.textContent = '';
          timeLabel.textContent = format.format(from) + ' – ' + format.format(to);
          notice.textContent = !rows.length ? 'No Orion channels available.' : scheduleAvailable ? '' : 'Schedule unavailable. You can still tune to a channel.';
          const head = element('div', 'guide-row guide-header');
          head.appendChild(element('span', 'guide-station', 'Channel'));
          const times = element('div', 'guide-times');
          for (let time = from; time < to; time += halfHour) {
            times.appendChild(element('span', '', format.format(time)));
          }
          head.appendChild(times);
          grid.appendChild(head);
          rows.forEach(function (entry, index) {
            renderRow(entry, index, to);
          });
          focus(restore || (rows.length ? 'guide-station-' + rows[0].channel.id : 'guide-now'));
        } catch (error) {
          if (ticket === generation && sequence === pageRequest) reconnect(error, notice);
        }
      });
      return _load.apply(this, arguments);
    }
    load(from, current.focus);
  }
  function showSettings() {
    const block = panel(shell(true), 'Settings');
    const ticket = generation;
    block.appendChild(element('p', 'muted', (settings.profile || 'Orion profile') + ' · ' + settings.server));
    ownVersion.then(function (version) {
      if (ticket !== generation || !version) return;
      const line = element('p', newerApp ? 'update-line' : 'muted', newerApp ? 'Version ' + newerApp + ' of this app is available; this TV has ' + version + '. ' + howToUpdate() : 'App version ' + version);
      block.insertBefore(line, connection);
    });
    const connection = status(block, 'Checking connection…');
    const quality = element('select');
    quality.dataset.focus = 'quality';
    ['best', '1080p', '720p', '480p', '360p'].forEach(function (value) {
      const option = element('option', '', value === 'best' ? 'Automatic' : value);
      option.value = value;
      quality.appendChild(option);
    });
    quality.value = settings.quality || 'best';
    quality.addEventListener('change', function () {
      settings.quality = quality.value;
      saveSettings();
    });
    block.appendChild(directPlaySelect());
    block.appendChild(field('Playback quality', quality));
    const volume = element('select');
    volume.dataset.focus = 'volume-leveling';
    ['On', 'Off'].forEach(function (label) {
      const option = element('option', '', label);
      option.value = label;
      volume.appendChild(option);
    });
    volume.value = settings.volumeLeveling === false ? 'Off' : 'On';
    volume.addEventListener('change', function () {
      settings.volumeLeveling = volume.value === 'On';
      saveSettings();
    });
    block.appendChild(field('Volume leveling', volume));
    request('/api/roku/browse?section=themes&limit=100').then(function (data) {
      if (ticket !== generation) return;
      connection.textContent = 'Connected to Orion Server.';
      const themes = Array.isArray(data.items) ? data.items : [];
      if (!themes.length) return;
      const theme = element('select');
      theme.dataset.focus = 'theme';
      const fallback = element('option', '', 'Orion default');
      fallback.value = '';
      theme.appendChild(fallback);
      themes.forEach(function (item) {
        const option = element('option', '', item.title);
        option.value = item.id;
        theme.appendChild(option);
      });
      theme.value = settings.theme && settings.theme.id || '';
      if (theme.selectedIndex < 0) theme.selectedIndex = 0;
      theme.addEventListener('change', function () {
        settings.theme = themes.find(function (item) {
          return item.id === theme.value;
        }) || null;
        applyTheme(settings.theme);
        saveSettings();
      });
      block.insertBefore(field('Theme', theme), actions);
    }).catch(function (error) {
      if (ticket === generation) reconnect(error, connection);
    });
    const actions = element('div', 'actions');
    actions.appendChild(button('Change server', function () {
      navigate({
        name: 'setup'
      });
    }, 'server'));
    actions.appendChild(button('Switch profile', function () {
      clearSession();
      navigate({
        name: 'profiles'
      }, true);
    }, 'switch'));
    block.appendChild(actions);
    focus(view.focus || 'quality');
  }
  function releaseSession(state, sessionId) {
    if (!sessionId) return;
    request('/api/hls/' + encodeURIComponent(sessionId), {
      method: 'DELETE',
      server: state.server,
      token: state.token
    }).catch(function () {});
  }
  function stopPlayer() {
    if (!player) return;
    const state = player;
    player = null;
    clearTimeout(state.hideTimer);
    clearTimeout(state.startTimer);
    (state.partyStops || []).forEach(function (stop) {
      stop();
    });
    state.media.pause();
    clearSource(state.media);
    releaseSession(state, state.sessionId);
  }
  function playMedia(_x6) {
    return _playMedia.apply(this, arguments);
  }
  function _playMedia() {
    _playMedia = _asyncToGenerator(function* (state) {
      try {
        yield state.media.play();
      } catch (error) {
        if (player !== state || error.name === 'AbortError') return;
        if (error.name === 'NotAllowedError') {
          clearTimeout(state.startTimer);
          state.notice.textContent = 'Select Play to start playback.';
          focus('player-toggle');
        } else if (!state.media.error) {
          state.notice.textContent = 'The TV could not start this stream.';
        }
      }
    });
    return _playMedia.apply(this, arguments);
  }
  function showControls(state) {
    state.controls.classList.remove('hidden');
    clearTimeout(state.hideTimer);
    if (!state.music && !state.media.paused && !state.failed) {
      state.hideTimer = setTimeout(function () {
        if (!state.media.paused && !state.failed) state.controls.classList.add('hidden');
      }, 4500);
    }
  }
  // Direct play: the file's picture as it is when this TV can show it (auto), always (force), or never.
  const directPlayWays = [['auto', 'Auto'], ['force', 'Force direct play'], ['never', 'No direct play']];
  function directPlay() {
    return directPlayWays.some(function (way) {
      return way[0] === settings.directPlay;
    }) ? settings.directPlay : 'auto';
  }
  function directPlaySelect(changed) {
    const select = element('select');
    select.dataset.focus = 'direct-play';
    directPlayWays.forEach(function (way) {
      const option = element('option', '', way[1]);
      option.value = way[0];
      select.appendChild(option);
    });
    select.value = directPlay();
    select.addEventListener('change', function () {
      settings.directPlay = select.value;
      saveSettings();
      if (changed) changed();
    });
    return field('Direct play', select);
  }
  function tvAbilities() {
    const probe = document.createElement('video');
    const plays = ['h264'];
    [['hevc', 'hvc1.1.6.L153.B0'], ['hevc10', 'hvc1.2.4.L153.B0']].forEach(function (kind) {
      if (probe.canPlayType('video/mp4; codecs="' + kind[1] + '"')) plays.push(kind[0]);
    });
    // A TV that reads these kinds at this level has a 4K decoder.
    const height = plays.length > 1 ? 2160 : 1080;
    if (window.matchMedia && window.matchMedia('(dynamic-range: high)').matches) plays.push('hdr');
    return '&height=' + height + '&plays=' + plays.join(',');
  }
  function playPosition(state) {
    return Math.floor((state.from || 0) + (state.media.currentTime || 0));
  }
  function seek(state, seconds) {
    const media = state.media;
    if (state.live || !Number.isFinite(media.duration) || !media.seekable.length) return;
    const start = media.seekable.start(0);
    const end = media.seekable.end(media.seekable.length - 1);
    media.currentTime = Math.max(start, Math.min(end, media.currentTime + seconds));
    showControls(state);
  }
  function timeLabel(seconds) {
    if (!Number.isFinite(seconds)) return '0:00';
    const whole = Math.floor(seconds);
    const minutes = Math.floor(whole / 60);
    return minutes + ':' + ('0' + whole % 60).slice(-2);
  }
  // Watch times: Orion decides when this TV may play. Warns before the time is over, then ends the video and shows the screen the admin chose.
  const watchWarnings = [1, 5, 10];
  function askWatchTime(state) {
    if (player !== state) return;
    request('/api/watch-time').then(function (time) {
      if (player !== state) return;
      if (time.open === false) {
        endWatchTime(state, time);
        return;
      }
      if (state.closed) {
        goBack();
        return;
      }
      const mark = time.minutesLeft && watchWarnings.find(function (minutes) {
        return time.minutesLeft <= minutes;
      });
      if (!mark || state.warnedAt === mark) return;
      state.warnedAt = mark;
      state.notice.textContent = time.message;
      showControls(state);
      setTimeout(function () {
        if (state.notice.textContent === time.message) state.notice.textContent = '';
      }, 8000);
    }, function () {/* No answer says nothing about the time. */});
  }
  function endWatchTime(state, time) {
    if (state.closed) return;
    clearTimeout(state.startTimer);
    state.closed = true;
    state.failed = true;
    state.source = '';
    state.media.pause();
    clearSource(state.media);
    showControls(state);
    const screen = time.screen || { title: 'Watch time', text: time.message };
    const page = element('main', 'watch-screen');
    if (screen.picture) page.style.backgroundImage = 'url("' + urlFor(screen.picture) + '")';
    const words = element('div', 'watch-screen-words');
    if (screen.title) words.appendChild(element('h1', '', screen.title));
    if (screen.text) words.appendChild(element('p', '', screen.text));
    if (screen.again) words.appendChild(element('p', 'watch-screen-again', screen.again));
    words.appendChild(button('Back', goBack, 'watch-back'));
    page.appendChild(words);
    app.textContent = '';
    app.appendChild(page);
    focus('watch-back');
  }
  function watchTheTime(state) {
    const timer = setInterval(function () {
      if (player === state) askWatchTime(state);else clearInterval(timer);
    }, 60000);
  }
  // ── Watch together ──────────────────────────────────────────────────────
  function connectParty() {
    together.connect(settings.server, function () {
      return {
        Authorization: 'Bearer ' + settings.token,
        'X-Orion-Device': deviceId(),
        'X-Orion-Device-Name': platform.name || 'LG TV'
      };
    });
  }
  function partyNumber(code) {
    return code.slice(0, 3) + ' ' + code.slice(3);
  }
  function titleOf(item) {
    const show = item.seriesTitle || item.showName;
    return show ? show + ' · ' + item.title : item.title;
  }
  /** Somebody on this Orion invites whoever watches here: it pops up over any page and over a video. */
  const seenInvitations = {};
  let invitationShown = false;
  function lookForInvitations() {
    if (!together || !settings.token || invitationShown || together.party.now || document.hidden) return;
    request('/api/party/invitations').then(function (answer) {
      const invitation = (answer.invitations || []).find(function (one) {
        return !seenInvitations[one.code];
      });
      if (invitation && !invitationShown && !together.party.now) showInvitation(invitation);
    }, function () {/* An older Orion knows no invitations. */});
  }
  function showInvitation(invitation) {
    seenInvitations[invitation.code] = invitationShown = true;
    const before = document.activeElement;
    const box = element('section', 'invitation');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Invitation');
    box.appendChild(element('h2', '', (invitation.host || 'Somebody') + ' invites you to watch'));
    box.appendChild(element('p', '', (invitation.show ? invitation.show + ' · ' : '') + invitation.title));
    const row = element('div', 'actions');
    const join = button('Join', function () {
      close();
      connectParty();
      together.party.join(invitation.code).then(function () {
        const room = together.party.now;
        playInParty(room.mediaId, titleOf(room.item), Boolean(player));
      }, function () {/* The party ended meanwhile. */});
    }, 'invitation-join', 'primary');
    const refuse = button('Not now', function () {
      close();
      request('/api/party/' + invitation.code + '/no', { method: 'POST', body: '{}' }).catch(function () {});
    }, 'invitation-no');
    function close() {
      document.removeEventListener('keydown', onKey, true);
      box.remove();
      invitationShown = false;
      if (before && before.focus) before.focus();
    }
    /** The remote belongs to the box while it is open. */
    function onKey(event) {
      if (event.keyCode === 13) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.keyCode === 37) join.focus();
      if (event.keyCode === 39) refuse.focus();
      if (event.keyCode === 461 || event.key === 'Escape') refuse.click();
    }
    row.appendChild(join);
    row.appendChild(refuse);
    box.appendChild(row);
    document.body.appendChild(box);
    document.addEventListener('keydown', onKey, true);
    join.focus();
  }
  setInterval(lookForInvitations, 10000);
  /** Another player for the same title or the party's next one, which stays in the party. */
  function playInParty(id, title, replace) {
    navigate({
      name: 'player',
      kind: 'video',
      id: id,
      title: title,
      together: true
    }, replace);
  }
  /** The party's part of the player: the number, who is in it, the faces, and keeping step. */
  function partyControls(state, current, layout, buttons) {
    const party = together.party;
    const line = element('p', 'muted party-line');
    const row = element('div', 'actions party-actions');
    let faces = null;
    let named = '';
    state.controls.insertBefore(line, state.notice);
    state.controls.insertBefore(row, buttons);
    function closeFaces() {
      if (faces) faces.close();
      faces = null;
    }
    function draw() {
      const room = party.now;
      const words = room ? 'Watching together · number ' + partyNumber(room.code) + ' · ' + room.people.map(function (person) {
        return person.you ? 'You' : person.name;
      }).join(', ') + (room.isHost || room.everyone ? '' : ' · ' + room.host + ' has the remote') : '';
      line.textContent = words;
      const wanted = room ? [room.isHost, room.everyone, Boolean(faces)].join() : 'none';
      if (wanted === named) return;
      named = wanted;
      const focused = document.activeElement && document.activeElement.dataset.focus;
      row.textContent = '';
      if (!room) return;
      row.appendChild(button(faces ? 'Close the faces' : 'Show the faces', function () {
        if (faces) closeFaces();else faces = together.faces(layout);
        draw();
      }, 'party-faces'));
      if (room.isHost) row.appendChild(button(room.everyone ? 'Only I may pause' : 'Everybody may pause', function () {
        party.tell({
          everyone: !party.now.everyone
        });
      }, 'party-everyone'));
      row.appendChild(button(room.isHost ? 'End the party' : 'Leave the party', function () {
        party.leave();
      }, 'party-leave'));
      if (/^party-/.test(focused || '')) focus(focused);
    }
    function changed() {
      const room = party.now;
      if (room && room.clip && !room.isHost) {
        navigate({ name: 'trailer', together: true }, true);
        return;
      }
      if (!room) {
        closeFaces();
        if (party.ended) state.notice.textContent = party.ended;
        party.ended = '';
        showControls(state);
        const lost = !document.activeElement || document.activeElement === document.body || /^party-/.test(document.activeElement.dataset.focus || '');
        draw();
        if (lost) focus('player-toggle');
        return;
      }
      if (!room.isHost && room.item && room.item.id === room.mediaId && String(room.mediaId) !== String(current.id)) {
        playInParty(room.mediaId, titleOf(room.item), true);
        return;
      }
      draw();
    }
    state.enterParty = function () {
      if (!party.now) return;
      faces = together.faces(layout);
      state.partyStops = [party.subscribe(changed), closeFaces, together.keepInStep(state.media, function () {
        return {
          item: {
            id: current.id
          },
          position: function () {
            return (state.from || 0) + (state.media.currentTime || 0);
          },
          seekTo: function (seconds) {
            const inside = seconds - (state.from || 0);
            const seekable = state.media.seekable;
            if (inside >= 0 && seekable.length && inside < seekable.end(seekable.length - 1)) state.media.currentTime = inside;else playInParty(current.id, current.title, true);
          }
        };
      })];
      changed();
      showControls(state);
    };
  }
  /** The trailers of whoever started the party. The title's own player is closed meanwhile, because a TV plays one video at a time. */
  function showPartyTrailer() {
    const party = together.party;
    const layout = element('main', 'player');
    const media = element('video');
    media.autoplay = true;
    media.setAttribute('playsinline', '');
    layout.appendChild(media);
    const back = button('Back', goBack, 'player-back');
    layout.appendChild(back);
    app.replaceChildren ? app.replaceChildren(layout) : (app.textContent = '', app.appendChild(layout));
    const faces = together.faces(layout);
    let shown = '';
    const stop = party.subscribe(look);
    trailerStop = function () {
      stop();
      faces.close();
      media.pause();
      clearSource(media);
    };
    function look() {
      const room = party.now;
      if (!room) return goBack();
      if (!room.clip) return playInParty(room.mediaId, titleOf(room.item), true);
      if (room.clip.id === shown) return;
      shown = room.clip.id;
      const from = room.clip.position;
      media.onloadedmetadata = function () {
        if (from > 2 && from < media.duration) media.currentTime = from;
      };
      setSource(media, urlFor(room.clip.url, true));
      const playing = media.play();
      if (playing) playing.catch(function () {});
    }
    back.focus();
    look();
  }
  function showTogether() {
    const main = shell(true);
    heading(main, 'Watch together', true);
    main.appendChild(element('p', 'muted', 'Enter the number of a party to join it. To start your own, play a movie or an episode and choose Watch together.'));
    const form = element('form', 'actions search-form');
    const input = element('input');
    input.type = 'tel';
    input.maxLength = 7;
    input.dataset.focus = 'party-number';
    input.placeholder = '6 numbers';
    input.setAttribute('aria-label', 'Number of the party');
    form.appendChild(input);
    const join = button('Join', function () {}, 'party-join', 'primary');
    join.type = 'submit';
    form.appendChild(join);
    main.appendChild(form);
    const notice = status(main);
    const ticket = generation;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const code = input.value.replace(/\D/g, '');
      if (code.length !== 6) {
        notice.textContent = 'The number has 6 digits. It is in the player of whoever invited you.';
        return;
      }
      notice.textContent = 'Joining…';
      connectParty();
      together.party.join(code).then(function () {
        const room = together.party.now;
        if (ticket !== generation) together.party.leave();else playInParty(room.mediaId, titleOf(room.item));
      }, function (error) {
        if (ticket === generation) notice.textContent = error.message;
      });
    });
    focus(view.focus || 'party-number');
  }
  function showPlayer() {
    return _showPlayer.apply(this, arguments);
  }
  function _showPlayer() {
    _showPlayer = _asyncToGenerator(function* () {
      const current = view;
      const music = current.kind === 'music';
      const layout = element('main', music ? 'player music-player' : 'player');
      const media = element(music ? 'audio' : 'video');
      media.setAttribute('playsinline', '');
      media.preload = 'auto';
      layout.appendChild(media);
      const controls = element('section', 'player-controls');
      controls.appendChild(element('h1', '', current.title));
      const notice = status(controls, 'Preparing playback…');
      notice.classList.add('player-status');
      const buttons = element('div', 'actions');
      buttons.appendChild(button('Back', goBack, 'player-back'));
      const state = {
        media: media,
        controls: controls,
        notice: notice,
        live: current.kind === 'channels' || current.kind === 'iptv',
        server: settings.server,
        token: settings.token,
        music: music,
        from: Number(current.from) || 0
      };
      let queueIndex = -1;
      const queue = current.queue || [];
      if (music) {
        const source = current.item && artwork(current.item);
        const cover = element('div', 'music-art');
        if (source) {
          const image = element('img');
          image.alt = '';
          image.src = source;
          cover.appendChild(image);
        }
        layout.appendChild(cover);
        if (current.item && current.item.subtitle) {
          controls.insertBefore(element('p', 'muted', current.item.subtitle), notice);
        }
        queueIndex = queue.findIndex(function (item) {
          return item.id === current.id;
        });
        if (queueIndex >= 0) {
          controls.insertBefore(element('p', 'muted', 'Track ' + (queueIndex + 1) + ' of ' + queue.length), notice);
          const upcoming = queue[queueIndex + 1];
          if (upcoming) controls.insertBefore(element('p', 'muted', 'Up next · ' + upcoming.title), notice);
        }
      }
      function changeTrack(index) {
        const item = queue[index];
        if (!item) return;
        navigate({
          name: 'player',
          title: item.title,
          id: item.id,
          kind: 'music',
          item: item,
          queue: queue
        }, true);
      }
      const toggle = button('Play', function () {
        if (!state.source || state.failed) return;
        if (media.paused) {
          playMedia(state);
        } else media.pause();
      }, 'player-toggle', 'primary');
      toggle.disabled = true;
      buttons.appendChild(toggle);
      if (!state.live) {
        buttons.appendChild(button('Back 15 seconds', function () {
          seek(state, -15);
        }, 'player-rewind'));
        buttons.appendChild(button('Ahead 15 seconds', function () {
          seek(state, 15);
        }, 'player-forward'));
      }
      if (music) {
        const previous = button('Previous track', function () {
          changeTrack(queueIndex - 1);
        }, 'music-previous');
        const next = button('Next track', function () {
          changeTrack(queueIndex + 1);
        }, 'music-next');
        previous.disabled = queueIndex <= 0;
        next.disabled = queueIndex < 0 || queueIndex + 1 >= queue.length;
        buttons.appendChild(previous);
        buttons.appendChild(next);
        buttons.appendChild(button('Stop', goBack, 'music-stop'));
      }
      if (!state.live) {
        const timeline = element('div', 'player-timeline');
        const progress = element('input');
        progress.type = 'range';
        progress.min = '0';
        progress.step = '1';
        progress.max = '0';
        progress.value = '0';
        progress.disabled = true;
        progress.dataset.focus = 'player-progress';
        progress.setAttribute('aria-label', 'Playback position');
        const times = element('span', 'muted', '0:00 / 0:00');
        /** A place in the title: in what this TV already has, or by starting there. */
        function goTo(seconds) {
          const room = together && together.party.now;
          const inside = seconds - (state.from || 0);
          const seekable = media.seekable;
          if (music || inside >= 0 && seekable.length && inside < seekable.end(seekable.length - 1)) {
            seek(state, inside - media.currentTime);
            return;
          }
          if (room && !room.mayControl) return;
          const start = function () {
            if (player === state) navigate(Object.assign({}, current, {
              from: seconds
            }), true);
          };
          // The party has to know first: a new player starts where the party is.
          if (room) together.party.tell({
            position: seconds,
            playing: true
          }).then(start);else start();
        }
        function updateProgress() {
          const valid = Number.isFinite(media.duration) && media.duration > 0;
          const start = state.from || 0;
          const length = Math.max(state.length || 0, start + (media.duration || 0));
          progress.disabled = !valid;
          progress.max = valid ? String(Math.floor(length)) : '0';
          if (document.activeElement !== progress) progress.value = String(Math.floor(start + (media.currentTime || 0)));
          times.textContent = timeLabel(start + (media.currentTime || 0)) + ' / ' + timeLabel(valid ? length : 0);
        }
        progress.addEventListener('change', function () {
          goTo(Number(progress.value));
          updateProgress();
        });
        ['durationchange', 'timeupdate', 'seeked'].forEach(function (name) {
          media.addEventListener(name, updateProgress);
        });
        timeline.appendChild(progress);
        timeline.appendChild(times);
        controls.appendChild(timeline);
      }
      if (!music) {
        const tracks = element('div', 'actions player-tracks');
        controls.appendChild(tracks);
        function trackSelector(label, list, captions) {
          const available = Array.from(list || []);
          if (!available.length || !captions && available.length < 2) return;
          const select = element('select');
          select.dataset.focus = 'track-' + label;
          if (captions) {
            const off = element('option', '', 'Off');
            off.value = '-1';
            select.appendChild(off);
          }
          available.forEach(function (track, index) {
            const option = element('option', '', track.label || track.language || 'Track ' + (index + 1));
            option.value = String(index);
            option.selected = captions ? track.mode === 'showing' : track.enabled;
            select.appendChild(option);
          });
          select.addEventListener('change', function () {
            available.forEach(function (track, index) {
              const enabled = index === Number(select.value);
              if (captions) track.mode = enabled ? 'showing' : 'disabled';else track.enabled = enabled;
            });
          });
          tracks.appendChild(field(label, select));
        }
        function updateTracks() {
          tracks.textContent = '';
          trackSelector('Audio', media.audioTracks, false);
          trackSelector('Subtitles', Array.from(media.textTracks || []).filter(function (track) {
            return track.kind === 'subtitles' || track.kind === 'captions';
          }), true);
        }
        media.addEventListener('loadedmetadata', updateTracks);
        [media.audioTracks, media.textTracks].forEach(function (list) {
          if (list && list.addEventListener) list.addEventListener('addtrack', updateTracks);
        });
      }
      if (!music && !state.live) {
        const ways = element('div', 'actions player-tracks');
        ways.appendChild(directPlaySelect(function () {
          navigate(Object.assign({}, current, {
            from: playPosition(state),
            convert: false
          }), true);
        }));
        controls.appendChild(ways);
      }
      const title = !music && !state.live;
      const party = title && together && together.party;
      const starting = Boolean(party && current.together === 'start');
      const inParty = Boolean(party && (starting || current.together && party.now));
      if (party && !inParty) buttons.appendChild(button('Watch together', function () {
        navigate(Object.assign({}, current, {
          from: playPosition(state),
          together: 'start'
        }), true);
      }, 'player-together'));
      controls.appendChild(buttons);
      if (party) partyControls(state, current, layout, buttons);
      layout.appendChild(controls);
      app.textContent = '';
      app.appendChild(layout);
      player = state;
      watchTheTime(state);
      focus('player-back');
      media.addEventListener('playing', function () {
        if (player !== state) return;
        clearTimeout(state.startTimer);
        notice.textContent = '';
        toggle.textContent = 'Pause';
        showControls(state);
      });
      media.addEventListener('pause', function () {
        if (player !== state) return;
        toggle.textContent = 'Play';
        showControls(state);
      });
      media.addEventListener('ended', function () {
        if (player !== state) return;
        if (music && queueIndex >= 0 && queue[queueIndex + 1]) {
          changeTrack(queueIndex + 1);
          return;
        }
        notice.textContent = 'Playback finished.';
        toggle.textContent = 'Play again';
        showControls(state);
      });
      media.addEventListener('error', function () {
        if (player !== state || !state.source || state.failed) return;
        if (state.liveFallback) {
          state.source = state.liveFallback;
          state.liveFallback = '';
          setSource(media, state.source);
          if (!document.hidden) playMedia(state);
          return;
        }
        clearTimeout(state.startTimer);
        if (state.untouched && directPlay() !== 'force') {
          navigate(Object.assign({}, current, {
            from: playPosition(state),
            convert: true
          }), true);
          return;
        }
        state.failed = true;
        toggle.disabled = true;
        notice.textContent = state.untouched ? 'This TV can\'t play this file as it is' + (state.picture ? ': ' + state.picture : '') + '. Set Direct play to Auto and Orion will convert it.' : 'The TV could not play this stream' + (media.error ? ' (code ' + media.error.code + ').' : '.');
        buttons.appendChild(button('Retry', function () {
          navigate(current, true);
        }, 'player-retry'));
        showControls(state);
        focus('player-retry');
        askWatchTime(state);
      });
      layout.addEventListener('pointermove', function () {
        showControls(state);
      });
      try {
        const id = encodeURIComponent(current.id);
        const quality = '?quality=' + encodeURIComponent(settings.quality || 'best');
        let source;
        if (current.kind === 'channels') {
          const watch = yield request('/api/sf/channels/' + id + '/watch', {
            method: 'POST',
            timeout: 40000
          });
          source = watch.hlsUrl;
          if (source && source.indexOf('/sf/preseg-channel/') !== -1) {
            state.liveFallback = urlFor('/sf/hls/' + id + '/index.m3u8', true);
          }
        } else if (current.kind === 'iptv') {
          source = '/api/roku/iptv/' + id + '?quality=' + encodeURIComponent(!settings.quality || settings.quality === 'best' ? '720p' : settings.quality);
        } else if (current.kind === 'music') {
          source = '/api/roku/audio/' + id;
        } else {
          const level = settings.volumeLeveling === false ? '0' : '1';
          if (inParty) connectParty();
          // Joining: a few seconds ahead, because starting takes that long.
          if (inParty && party.now) state.from = Math.max(0, party.target() + (party.now.playing ? 4 : 0));
          const place = (state.from ? '&from=' + state.from : '') + (inParty ? '&together=1' + (party.now ? '' : '&clock=1') : '');
          const result = yield request('/api/roku/playback/' + id + quality + '&volumeLeveling=' + level + '&direct=' + (current.convert ? 'never' : directPlay()) + tvAbilities() + place, {
            timeout: 40000
          });
          if (player !== state) {
            releaseSession(state, result.sessionId);
            return;
          }
          state.sessionId = result.sessionId;
          state.untouched = result.quality === 'original';
          state.picture = result.video || '';
          state.length = Number(result.length) || 0;
          source = result.playlistUrl;
          if (inParty) {
            if (Number(result.startedAt) >= 0) state.from = Number(result.startedAt);
            if (!party.now) yield party.start({
              id: current.id,
              title: current.title
            }, state.from, false);
            if (player !== state) return;
            view.together = true;
            history.replaceState(view, '');
          }
        }
        if (player !== state) return;
        if (!source) throw new Error('Orion did not return a playback address.');
        state.source = urlFor(source, true);
        setSource(media, state.source);
        toggle.disabled = false;
        if (inParty) state.enterParty();
        state.startTimer = setTimeout(function () {
          if (player !== state) return;
          notice.textContent = 'Still waiting for the stream. You can go back and try again.';
        }, 40000);
        if (!document.hidden) playMedia(state);else state.waitingForVisibility = true;
      } catch (error) {
        if (player !== state) return;
        reconnect(error, notice);
        if (player !== state) return;
        state.failed = true;
        if (error.status === 423) askWatchTime(state);
        buttons.appendChild(button('Retry', function () {
          navigate(current, true);
        }, 'player-retry'));
        focus('player-retry');
      }
    });
    return _showPlayer.apply(this, arguments);
  }
  function render(next) {
    stopCardPreview();
    stopPreview();
    stopPlayer();
    trailerStop();
    trailerStop = function () {};
    generation++;
    const pending = next || {};
    if (!settings.server) view = {
      name: 'setup',
      focus: pending.focus
    };else if (!settings.token && ['setup', 'profiles', 'login'].indexOf(pending.name) === -1) {
      view = {
        name: 'profiles'
      };
    } else if (settings.token && ['profiles', 'login'].indexOf(pending.name) !== -1) {
      view = {
        name: 'home'
      };
    } else view = pending.name ? pending : {
      name: 'home'
    };
    view.orionDepth = Number(pending.orionDepth) || 0;
    if (together && !((view.name === 'player' || view.name === 'trailer') && view.together)) together.party.leave();
    history.replaceState(view, '');
    if (view.name === 'setup') return showSetup();
    if (view.name === 'profiles') return showProfiles();
    if (view.name === 'login') return showLogin();
    if (view.name === 'browse' || view.name === 'episodes') return showBrowse();
    if (view.name === 'settings') return showSettings();
    if (view.name === 'search') return showSearch();
    if (view.name === 'together' && together) return showTogether();
    if (view.name === 'details') return showDetails();
    if (view.name === 'player') return showPlayer();
    if (view.name === 'trailer' && together && together.party.now) return showPartyTrailer();
    return showHome();
  }
  function navigate(next, replace) {
    next.orionDepth = (view.orionDepth || 0) + (replace ? 0 : 1);
    if (replace) history.replaceState(next, '');else {
      view.focus = document.activeElement && document.activeElement.dataset.focus;
      history.replaceState(view, '');
      history.pushState(next, '');
    }
    render(next);
  }
  function goBack() {
    if (backPending) return;
    if (view.orionDepth > 0) {
      backPending = true;
      history.back();
      return;
    }
    if (window.webOS && typeof window.webOS.platformBack === 'function') window.webOS.platformBack();else window.close();
  }
  function openPendingLaunch() {
    if (!pendingLaunch || !settings.token || !view) return;
    const next = pendingLaunch;
    pendingLaunch = null;
    navigate(next);
  }
  function onPlatformLaunch(event) {
    const detail = event.detail && (event.detail.parameters || event.detail);
    if (!detail || typeof detail !== 'object') return;
    const sections = {
      movies: 'Movies',
      tvShows: 'TV Shows',
      music: 'Music',
      musicVideos: 'Music Videos',
      channels: 'Live TV',
      collections: 'Collections'
    };
    const id = detail.contentId || detail.mediaId;
    const kind = String(detail.mediaType || '').toLowerCase();
    const title = typeof detail.title === 'string' ? detail.title : 'Orion';
    if (typeof detail.showName === 'string' && detail.showName.trim()) {
      pendingLaunch = {
        name: 'episodes',
        show: detail.showName,
        title: detail.showName
      };
    } else if (typeof id === 'string' && id.trim() && id.length <= 256) {
      const playable = kind === 'music' ? 'music' : kind === 'channel' || kind === 'live' ? 'channels' : 'video';
      pendingLaunch = {
        name: 'player',
        id: id,
        kind: playable,
        title: title
      };
    } else if (Object.prototype.hasOwnProperty.call(sections, detail.section)) {
      pendingLaunch = {
        name: 'browse',
        section: detail.section,
        title: sections[detail.section]
      };
    } else return;
    openPendingLaunch();
  }
  function focusNext(key) {
    const active = document.activeElement;
    const origin = active && active.getBoundingClientRect();
    const options = Array.from(app.querySelectorAll('[data-focus]')).filter(function (item) {
      return !item.disabled && item.getClientRects().length && getComputedStyle(item).visibility !== 'hidden';
    });
    if (options.indexOf(active) === -1 || !origin) {
      focus(options[0] && options[0].dataset.focus);
      return;
    }
    const track = active.closest('.shelf-track');
    if (track && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      const next = key === 'ArrowLeft' ? active.previousElementSibling : active.nextElementSibling;
      if (next) focus(next.dataset.focus);
      return;
    }
    if (track) {
      const shelf = track.parentElement;
      const adjacent = key === 'ArrowUp' ? shelf.previousElementSibling : shelf.nextElementSibling;
      const adjacentTrack = adjacent && adjacent.querySelector('.shelf-track');
      if (adjacentTrack) {
        const index = Array.prototype.indexOf.call(track.children, active);
        focus(adjacentTrack.children[Math.min(index, adjacentTrack.children.length - 1)].dataset.focus, true);
        return;
      }
    }
    if (active.dataset.guideRow !== undefined) {
      const row = Number(active.dataset.guideRow);
      const vertical = key === 'ArrowUp' || key === 'ArrowDown';
      if (vertical) {
        const adjacent = options.filter(function (item) {
          return Number(item.dataset.guideRow) === row + (key === 'ArrowUp' ? -1 : 1);
        });
        if (adjacent.length) {
          const time = (Number(active.dataset.guideStart) + Number(active.dataset.guideEnd)) / 2;
          const match = adjacent.find(function (item) {
            return Number(item.dataset.guideStart) <= time && time < Number(item.dataset.guideEnd);
          });
          focus((match || adjacent[0]).dataset.focus);
          return;
        }
        if (key === 'ArrowDown') return;
      } else {
        const sameRow = options.filter(function (item) {
          return Number(item.dataset.guideRow) === row;
        });
        const next = sameRow[sameRow.indexOf(active) + (key === 'ArrowLeft' ? -1 : 1)];
        if (next) focus(next.dataset.focus);
        return;
      }
    }
    const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
    const sign = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
    let winner;
    let best = Infinity;
    options.forEach(function (item) {
      if (item === active) return;
      const rect = item.getBoundingClientRect();
      const dx = (rect.left + rect.right - origin.left - origin.right) / 2;
      const dy = (rect.top + rect.bottom - origin.top - origin.bottom) / 2;
      const main = (horizontal ? dx : dy) * sign;
      const cross = Math.abs(horizontal ? dy : dx);
      const crossSize = horizontal ? (rect.height + origin.height) / 2 : (rect.width + origin.width) / 2;
      if (main <= 1) return;
      const score = main + cross * 2 + (cross >= crossSize ? 400 : 0);
      if (score < best) {
        best = score;
        winner = item;
      }
    });
    if (winner) focus(winner.dataset.focus);
  }
  document.addEventListener('keydown', function (event) {
    const keys = {
      27: 'Escape',
      37: 'ArrowLeft',
      38: 'ArrowUp',
      39: 'ArrowRight',
      40: 'ArrowDown',
      461: 'Back',
      19: 'MediaPause',
      415: 'MediaPlay',
      413: 'MediaStop',
      412: 'MediaRewind',
      417: 'MediaFastForward'
    };
    const key = keys[event.keyCode] || event.key;
    const editing = /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName || '');
    if (key === 'Back' || key === 'Escape' && !editing && view.orionDepth > 0) {
      event.preventDefault();
      const keyboard = window.webOS && window.webOS.keyboard;
      if (key === 'Back' && editing && keyboard && typeof keyboard.isShowing === 'function' && keyboard.isShowing()) {
        event.target.blur();
        return;
      }
      goBack();
      return;
    }
    if (player) {
      const controlsHidden = player.controls.classList.contains('hidden');
      showControls(player);
      if (key === 'MediaStop') {
        event.preventDefault();
        goBack();
        return;
      }
      if (key === 'MediaPlay' || key === 'MediaPause' || key === 'MediaPlayPause') {
        event.preventDefault();
        if (key === 'MediaPause' || key === 'MediaPlayPause' && !player.media.paused) player.media.pause();else if (player.source) playMedia(player);
        return;
      }
      if (key === 'MediaRewind' || key === 'MediaFastForward') {
        event.preventDefault();
        seek(player, key === 'MediaRewind' ? -15 : 15);
        return;
      }
      if (controlsHidden) {
        event.preventDefault();
        focus(player.source && !player.failed ? 'player-toggle' : 'player-back');
        return;
      }
    }
    if (/^Arrow(?:Left|Right|Up|Down)$/.test(key) && (!editing || event.target.tagName === 'INPUT' && (key === 'ArrowUp' || key === 'ArrowDown'))) {
      event.preventDefault();
      movingFocus = true;
      try {
        focusNext(key);
      } finally {
        movingFocus = false;
      }
    }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopCardPreview();
    if (document.hidden && player) player.media.pause();
    if (!document.hidden && player && player.waitingForVisibility) {
      player.waitingForVisibility = false;
      playMedia(player);
    }
  });
  document.addEventListener('webOSLaunch', onPlatformLaunch);
  document.addEventListener('webOSRelaunch', function (event) {
    const system = window.webOSSystem || window.PalmSystem;
    if (system && typeof system.activate === 'function') system.activate();
    onPlatformLaunch(event);
  });
  window.addEventListener('scroll', updatePageScrollbar);
  window.addEventListener('resize', updatePageScrollbar);
  window.addEventListener('pagehide', function (event) {
    stopPlayer();
    if (!event.persisted) stopPreview();
  });
  window.addEventListener('popstate', function (event) {
    backPending = false;
    render(event.state || {
      name: 'home'
    });
  });
  const splash = document.getElementById('startup');
  applyTheme(settings.theme);
  if (splash) {
    ownVersion.then(function (version) {
      if (version) splash.querySelector('.startup-version').textContent = 'v' + version;
    });
  }
  setTimeout(lookForUpdate, 8000);
  setInterval(lookForUpdate, 6 * 3600 * 1000);
  const firstView = render(!settings.server ? {
    name: 'setup'
  } : {
    name: settings.token ? 'home' : 'profiles'
  });
  if (splash) {
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const minimumDisplay = new Promise(function (resolve) {
      setTimeout(resolve, reducedMotion ? 800 : 5000);
    });
    const removeSplash = function () {
      minimumDisplay.then(function () {
        splash.remove();
      });
    };
    Promise.resolve(firstView).then(removeSplash, removeSplash);
  }
})();
