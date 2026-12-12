/**
 * ORZ Games Universal WebGL SDK (v1.0.0)
 * Drop `<script src="/sdk/orz-sdk.js"></script>` into any Unity, Godot, or HTML5 WebGL build.
 * Works for BOTH offline single-player games and online 1v1 games (WebRTC P2P + SSE + InvitePanel).
 * Also degrades gracefully when opened standalone outside the ORZ Games iframe.
 */
(function (global) {
  'use strict';

  if (global.ORZ && global.ORZ.__initialized) return;

  var VERSION = '1.0.0';
  var isEmbedded = false;
  try {
    isEmbedded = Boolean(global.parent && global.parent !== global);
  } catch (_) {
    isEmbedded = false;
  }

  var targetOrigin = '*';
  try {
    if (isEmbedded && document.referrer) {
      var refOrigin = new URL(document.referrer).origin;
      if (refOrigin && refOrigin !== 'null') targetOrigin = refOrigin;
    } else if (global.location && global.location.origin && global.location.origin !== 'null') {
      targetOrigin = global.location.origin;
    }
  } catch (_) {
    targetOrigin = '*';
  }

  var standalonePrefix = 'orz-sdk-standalone:' + (global.location ? global.location.pathname : 'local') + ':';

  var state = {
    initialized: false,
    gameId: 'standalone',
    title: document.title || 'ORZ Game',
    player: { username: null, userId: null, displayName: null, avatar: null },
    highScore: 0,
    kv: {},
    multiplayerMode: 'offline',
    urlMode: 'solo',
    isOnlineEnabled: false,
    transport: 'relay',
    match: null,
  };

  var listeners = Object.create(null);
  var pendingReqs = Object.create(null);
  var reqSeq = 0;
  var readyResolvers = [];

  function emit(eventName, payload) {
    var list = listeners[eventName];
    if (!list || list.length === 0) return;
    var copy = list.slice();
    for (var i = 0; i < copy.length; i++) {
      try {
        copy[i](payload);
      } catch (err) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[ORZ SDK] Listener error on "' + eventName + '":', err);
        }
      }
    }
  }

  function on(eventName, handler) {
    if (typeof handler !== 'function') return function () {};
    if (!listeners[eventName]) listeners[eventName] = [];
    listeners[eventName].push(handler);
    return function () {
      off(eventName, handler);
    };
  }

  function off(eventName, handler) {
    var list = listeners[eventName];
    if (!list) return;
    listeners[eventName] = list.filter(function (fn) {
      return fn !== handler;
    });
  }

  function post(message) {
    if (!isEmbedded) return false;
    try {
      global.parent.postMessage(message, targetOrigin);
      return true;
    } catch (_) {
      try {
        global.parent.postMessage(message, '*');
        return true;
      } catch (__) {
        return false;
      }
    }
  }

  function request(message, timeoutMs) {
    if (!isEmbedded) {
      return Promise.reject(new Error('ORZ Hub host not detected (standalone mode).'));
    }
    var id = 'req_' + (++reqSeq) + '_' + Date.now().toString(36);
    var payload = Object.assign({}, message, { reqId: id });
    return new Promise(function (resolve, reject) {
      var timer = global.setTimeout(function () {
        delete pendingReqs[id];
        reject(new Error('ORZ SDK request timed out: ' + message.type));
      }, timeoutMs || 15000);
      pendingReqs[id] = {
        resolve: function (val) {
          global.clearTimeout(timer);
          resolve(val);
        },
        reject: function (err) {
          global.clearTimeout(timer);
          reject(err);
        },
      };
      if (!post(payload)) {
        global.clearTimeout(timer);
        delete pendingReqs[id];
        reject(new Error('Unable to communicate with ORZ Hub parent frame.'));
      }
    });
  }

  function resolveReadyWaiters() {
    var snapshot = getInitSnapshot();
    var waiting = readyResolvers.splice(0, readyResolvers.length);
    for (var i = 0; i < waiting.length; i++) {
      waiting[i](snapshot);
    }
  }

  function getInitSnapshot() {
    return {
      gameId: state.gameId,
      title: state.title,
      player: Object.assign({}, state.player),
      highScore: state.highScore,
      storage: Object.assign({}, state.kv),
      multiplayerMode: state.multiplayerMode,
      urlMode: state.urlMode,
      isOnlineEnabled: state.isOnlineEnabled,
      transport: state.transport,
      match: state.match ? Object.assign({}, state.match) : null,
      isEmbedded: isEmbedded,
    };
  }

  function loadStandaloneCache() {
    try {
      var hs = Number(global.localStorage.getItem(standalonePrefix + 'highscore') || '0');
      if (Number.isFinite(hs) && hs > 0) state.highScore = hs;
      var raw = global.localStorage.getItem(standalonePrefix + 'kv');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) state.kv = parsed;
      }
    } catch (_) {
      // ignore private mode
    }
  }

  function saveStandaloneCache() {
    try {
      global.localStorage.setItem(standalonePrefix + 'highscore', String(state.highScore));
      global.localStorage.setItem(standalonePrefix + 'kv', JSON.stringify(state.kv));
    } catch (_) {
      // ignore quota / private mode
    }
  }

  global.addEventListener('message', function (event) {
    if (!isEmbedded || event.source !== global.parent) return;
    var data = event.data;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

    switch (data.type) {
      case 'orz:init': {
        state.initialized = true;
        if (typeof data.gameId === 'string') state.gameId = data.gameId;
        if (typeof data.title === 'string') state.title = data.title;
        if (data.player && typeof data.player === 'object') state.player = data.player;
        if (typeof data.highScore === 'number' && Number.isFinite(data.highScore)) {
          state.highScore = data.highScore;
        }
        if (data.storage && typeof data.storage === 'object' && !Array.isArray(data.storage)) {
          state.kv = Object.assign({}, data.storage);
        }
        if (typeof data.multiplayerMode === 'string') state.multiplayerMode = data.multiplayerMode;
        if (data.urlMode === 'solo' || data.urlMode === 'online') state.urlMode = data.urlMode;
        state.isOnlineEnabled = Boolean(data.isOnlineEnabled);
        if (data.transport === 'p2p' || data.transport === 'relay') state.transport = data.transport;
        state.match = data.match && typeof data.match === 'object' ? data.match : null;

        resolveReadyWaiters();
        emit('init', getInitSnapshot());
        if (state.match) {
          emit('net:joined', { match: state.match, transport: state.transport });
        }
        break;
      }
      case 'orz:player': {
        if (data.player && typeof data.player === 'object') {
          state.player = data.player;
          emit('player', Object.assign({}, state.player));
        }
        break;
      }
      case 'orz:mode': {
        if (data.mode === 'solo' || data.mode === 'online') {
          state.urlMode = data.mode;
          emit('mode', data.mode);
        }
        break;
      }
      case 'orz:net:joined': {
        if (data.match && typeof data.match === 'object') {
          state.match = data.match;
        }
        if (data.transport === 'p2p' || data.transport === 'relay') {
          state.transport = data.transport;
        }
        emit('net:joined', { match: state.match, transport: state.transport });
        break;
      }
      case 'orz:net:match': {
        if (data.match && typeof data.match === 'object') {
          state.match = data.match;
          emit('net:match', state.match);
        }
        break;
      }
      case 'orz:net:message': {
        emit('net:message', { from: data.from, payload: data.payload });
        break;
      }
      case 'orz:net:transport': {
        if (data.mode === 'p2p' || data.mode === 'relay') {
          state.transport = data.mode;
          emit('net:transport', data.mode);
        }
        break;
      }
      case 'orz:net:left': {
        state.match = null;
        state.transport = 'relay';
        emit('net:left', null);
        break;
      }
      case 'orz:net:error': {
        emit('net:error', { message: String(data.message || 'Multiplayer error') });
        break;
      }
      case 'orz:reply': {
        var req = data.reqId ? pendingReqs[data.reqId] : null;
        if (req) {
          delete pendingReqs[data.reqId];
          if (data.ok) req.resolve(data.data);
          else req.reject(new Error(data.error || 'ORZ request failed'));
        }
        break;
      }
      default:
        break;
    }
  });

  var storageApi = {
    get: function (key, fallback) {
      if (Object.prototype.hasOwnProperty.call(state.kv, key)) {
        return state.kv[key];
      }
      return fallback !== undefined ? fallback : null;
    },
    set: function (key, value) {
      state.kv[key] = value;
      if (!isEmbedded) {
        saveStandaloneCache();
        return Promise.resolve({ key: key });
      }
      return request({ type: 'orz:storage:set', key: String(key), value: value });
    },
    remove: function (key) {
      delete state.kv[key];
      if (!isEmbedded) {
        saveStandaloneCache();
        return Promise.resolve();
      }
      return request({ type: 'orz:storage:remove', key: String(key) });
    },
    clear: function () {
      state.kv = {};
      if (!isEmbedded) {
        saveStandaloneCache();
        return Promise.resolve();
      }
      return request({ type: 'orz:storage:clear' });
    },
    all: function () {
      return Object.assign({}, state.kv);
    },
  };

  var netApi = {
    createRoom: function (initialState) {
      return request({
        type: 'orz:net:create',
        initialState: initialState && typeof initialState === 'object' ? initialState : {},
      });
    },
    joinRoom: function (matchId) {
      return request({ type: 'orz:net:join', matchId: String(matchId || '') });
    },
    leaveRoom: function () {
      if (!isEmbedded) {
        state.match = null;
        return Promise.resolve();
      }
      return request({ type: 'orz:net:leave' });
    },
    send: function (payload) {
      return post({ type: 'orz:net:send', payload: payload });
    },
    sendSnapshot: function (channel, payload) {
      return post({
        type: 'orz:net:snapshot',
        channel: typeof channel === 'string' && channel ? channel : 'snap',
        payload: payload,
      });
    },
    setState: function (statePatch, options) {
      var opts = options && typeof options === 'object' ? options : {};
      var msg = {
        type: 'orz:net:patch',
        statePatch: statePatch && typeof statePatch === 'object' ? statePatch : undefined,
        state: opts.replaceState && typeof opts.replaceState === 'object' ? opts.replaceState : undefined,
        status: opts.status,
        winnerRole: opts.winnerRole,
      };
      if (opts.awaitAck) {
        return request(msg);
      }
      post(msg);
      return Promise.resolve(state.match);
    },
    finishMatch: function (winnerRole, finalStatePatch) {
      return request({
        type: 'orz:net:finish',
        winnerRole: winnerRole || null,
        statePatch: finalStatePatch && typeof finalStatePatch === 'object' ? finalStatePatch : undefined,
      });
    },
    setInviteBarOpen: function (open) {
      post({ type: 'orz:net:invite-bar', open: Boolean(open) });
    },
    getMatch: function () {
      return state.match ? Object.assign({}, state.match) : null;
    },
    getRole: function () {
      return state.match ? state.match.role : null;
    },
    isHost: function () {
      return Boolean(state.match && state.match.role === 'host');
    },
    isConnected: function () {
      return Boolean(state.match && state.match.matchId);
    },
    getTransport: function () {
      return state.transport;
    },
    onJoined: function (fn) { return on('net:joined', fn); },
    onMatch: function (fn) { return on('net:match', fn); },
    onMessage: function (fn) { return on('net:message', fn); },
    onTransport: function (fn) { return on('net:transport', fn); },
    onLeft: function (fn) { return on('net:left', fn); },
    onError: function (fn) { return on('net:error', fn); },
  };

  var ORZ = {
    __initialized: true,
    version: VERSION,
    isEmbedded: isEmbedded,
    ready: function () {
      if (state.initialized) {
        return Promise.resolve(getInitSnapshot());
      }
      if (!isEmbedded) {
        loadStandaloneCache();
        state.initialized = true;
        var snap = getInitSnapshot();
        resolveReadyWaiters();
        return Promise.resolve(snap);
      }
      post({ type: 'orz:ready' });
      return new Promise(function (resolve) {
        readyResolvers.push(resolve);
      });
    },
    setScore: function (score) {
      var n = Number(score);
      if (!Number.isFinite(n) || n < 0) return;
      post({ type: 'orz:score', score: n });
    },
    setHighScore: function (score) {
      var n = Number(score);
      if (!Number.isFinite(n) || n < 0) return;
      if (n > state.highScore) state.highScore = n;
      if (!isEmbedded) {
        saveStandaloneCache();
        return;
      }
      post({ type: 'orz:highscore', score: n });
    },
    setStats: function (stats) {
      if (!Array.isArray(stats)) return;
      post({ type: 'orz:stats', stats: stats });
    },
    playSfx: function (name) {
      if (typeof name !== 'string' || !name) return;
      post({ type: 'orz:sfx', name: name });
    },
    getPlayer: function () {
      return Object.assign({}, state.player);
    },
    getHighScore: function () {
      return state.highScore;
    },
    getMode: function () {
      return state.urlMode;
    },
    storage: storageApi,
    net: netApi,
    on: on,
    off: off,
  };

  global.ORZ = ORZ;

  // Kick off handshake automatically as soon as the script runs.
  if (isEmbedded) {
    post({ type: 'orz:ready' });
  } else {
    loadStandaloneCache();
    state.initialized = true;
  }
})(window);
