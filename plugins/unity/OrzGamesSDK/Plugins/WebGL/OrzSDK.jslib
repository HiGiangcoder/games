mergeInto(LibraryManager.library, {
  OrzSDK_InitBridge: function (goNamePtr) {
    var goName = UTF8ToString(goNamePtr);
    if (!window.ORZ) {
      console.warn('[OrzSDK] window.ORZ not found. Use the ORZ WebGL Template or add <script src="/sdk/orz-sdk.js"></script>.');
      return;
    }
    if (window.__orzUnityBound) {
      window.ORZ.ready().then(function (snap) {
        SendMessage(goName, '__OnOrzInit', JSON.stringify(snap || {}));
      });
      return;
    }
    window.__orzUnityBound = true;

    function dispatch(method, payload) {
      try {
        var json = typeof payload === 'string' ? payload : JSON.stringify(payload === undefined ? null : payload);
        SendMessage(goName, method, json);
      } catch (e) {
        console.error('[OrzSDK] SendMessage error:', e);
      }
    }

    window.ORZ.on('init', function (d) { dispatch('__OnOrzInit', d); });
    window.ORZ.on('player', function (d) { dispatch('__OnOrzPlayer', d); });
    window.ORZ.on('mode', function (m) { dispatch('__OnOrzMode', String(m || 'solo')); });
    window.ORZ.on('net:joined', function (d) { dispatch('__OnOrzMatchJoined', d); });
    window.ORZ.on('net:match', function (d) { dispatch('__OnOrzMatchUpdated', d); });
    window.ORZ.on('net:message', function (d) { dispatch('__OnOrzPeerMessage', d); });
    window.ORZ.on('net:transport', function (m) { dispatch('__OnOrzTransport', String(m || 'relay')); });
    window.ORZ.on('net:left', function () { dispatch('__OnOrzMatchLeft', ''); });
    window.ORZ.on('net:error', function (d) { dispatch('__OnOrzNetError', d && d.message ? d.message : 'Multiplayer error'); });

    window.ORZ.ready().then(function (snap) {
      dispatch('__OnOrzInit', snap || {});
    });
  },

  OrzSDK_SetScore: function (score) {
    if (window.ORZ) window.ORZ.setScore(score);
  },

  OrzSDK_SetHighScore: function (score) {
    if (window.ORZ) window.ORZ.setHighScore(score);
  },

  OrzSDK_SetStatsJson: function (statsJsonPtr) {
    if (!window.ORZ) return;
    try {
      var stats = JSON.parse(UTF8ToString(statsJsonPtr));
      if (Array.isArray(stats)) window.ORZ.setStats(stats);
    } catch (e) {
      console.error('[OrzSDK] Invalid stats JSON:', e);
    }
  },

  OrzSDK_PlaySfx: function (namePtr) {
    if (window.ORZ) window.ORZ.playSfx(UTF8ToString(namePtr));
  },

  OrzSDK_SaveString: function (keyPtr, valuePtr) {
    if (window.ORZ) window.ORZ.storage.set(UTF8ToString(keyPtr), UTF8ToString(valuePtr));
  },

  OrzSDK_LoadString: function (keyPtr, fallbackPtr) {
    var key = UTF8ToString(keyPtr);
    var fallback = UTF8ToString(fallbackPtr);
    var value = fallback;
    if (window.ORZ) {
      var raw = window.ORZ.storage.get(key, fallback);
      if (raw !== null && raw !== undefined) {
        value = typeof raw === 'string' ? raw : JSON.stringify(raw);
      }
    }
    var len = lengthBytesUTF8(value) + 1;
    var buf = _malloc(len);
    stringToUTF8(value, buf, len);
    return buf;
  },

  OrzSDK_RemoveKey: function (keyPtr) {
    if (window.ORZ) window.ORZ.storage.remove(UTF8ToString(keyPtr));
  },

  OrzSDK_CreateRoom: function (initialStateJsonPtr) {
    if (!window.ORZ) return;
    var state = {};
    try {
      var raw = UTF8ToString(initialStateJsonPtr);
      if (raw) state = JSON.parse(raw);
    } catch (_) {}
    window.ORZ.net.createRoom(state).catch(function (err) {
      console.error('[OrzSDK] createRoom failed:', err);
    });
  },

  OrzSDK_JoinRoom: function (matchIdPtr) {
    if (!window.ORZ) return;
    window.ORZ.net.joinRoom(UTF8ToString(matchIdPtr)).catch(function (err) {
      console.error('[OrzSDK] joinRoom failed:', err);
    });
  },

  OrzSDK_LeaveRoom: function () {
    if (window.ORZ) window.ORZ.net.leaveRoom();
  },

  OrzSDK_SendFast: function (payloadJsonPtr) {
    if (!window.ORZ) return;
    var raw = UTF8ToString(payloadJsonPtr);
    try {
      window.ORZ.net.send(JSON.parse(raw));
    } catch (_) {
      window.ORZ.net.send(raw);
    }
  },

  OrzSDK_SendSnapshot: function (channelPtr, payloadJsonPtr) {
    if (!window.ORZ) return;
    var ch = UTF8ToString(channelPtr) || 'snap';
    var raw = UTF8ToString(payloadJsonPtr);
    try {
      window.ORZ.net.sendSnapshot(ch, JSON.parse(raw));
    } catch (_) {
      window.ORZ.net.sendSnapshot(ch, raw);
    }
  },

  OrzSDK_PatchState: function (patchJsonPtr, statusPtr) {
    if (!window.ORZ) return;
    try {
      var patch = JSON.parse(UTF8ToString(patchJsonPtr));
      var status = UTF8ToString(statusPtr);
      window.ORZ.net.setState(patch, status ? { status: status } : undefined);
    } catch (e) {
      console.error('[OrzSDK] Invalid patch JSON:', e);
    }
  },

  OrzSDK_FinishMatch: function (winnerRolePtr, finalPatchJsonPtr) {
    if (!window.ORZ) return;
    var winner = UTF8ToString(winnerRolePtr) || null;
    var patch = undefined;
    try {
      var raw = UTF8ToString(finalPatchJsonPtr);
      if (raw) patch = JSON.parse(raw);
    } catch (_) {}
    window.ORZ.net.finishMatch(winner, patch).catch(function (err) {
      console.error('[OrzSDK] finishMatch failed:', err);
    });
  },

  OrzSDK_SetInviteBarOpen: function (openInt) {
    if (window.ORZ) window.ORZ.net.setInviteBarOpen(Boolean(openInt));
  },
});
