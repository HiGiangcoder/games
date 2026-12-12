extends Node
## ORZ Games SDK Autoload for Godot 4 (Offline & Online 1v1 WebGL).
## Automatically bridges to `window.ORZ` on Web exports and falls back safely
## to local state when running inside the Godot Desktop Editor.

signal initialized(info: Dictionary)
signal player_changed(player: Dictionary)
signal mode_changed(mode: String)
signal match_joined(match_info: Dictionary, transport: String)
signal match_updated(match_info: Dictionary)
signal peer_message(from_role: String, payload: Variant)
signal transport_changed(mode: String)
signal match_left()
signal net_error(message: String)

var _is_web := false
var _initialized := false
var _player: Dictionary = {}
var _high_score: int = 0
var _mode: String = "solo"
var _match_info: Dictionary = {}
var _transport: String = "relay"
var _local_storage: Dictionary = {}

# Keep strong references to JS callbacks so Godot GC never releases them.
var _js_callbacks: Array = []


func _ready() -> void:
	_is_web = OS.has_feature("web")
	if _is_web:
		_attach_web_bridge()
	else:
		_initialized = true
		_player = { "username": "editor_dev", "userId": null, "displayName": "Godot Editor", "avatar": null }
		call_deferred("emit_signal", "initialized", {
			"gameId": "godot-editor",
			"player": _player,
			"highScore": _high_score,
			"storage": _local_storage,
			"urlMode": _mode,
			"isEmbedded": false,
		})


func _attach_web_bridge() -> void:
	var win = JavaScriptBridge.get_interface("window")
	if win == null:
		return
	var orz = win.ORZ
	if orz == null:
		push_warning("[OrzSDK] window.ORZ not found. Add `<script src=\"/sdk/orz-sdk.js\"></script>` to Web Export -> Head Include.")
		return

	var on_init = JavaScriptBridge.create_callback(_on_js_init)
	var on_player = JavaScriptBridge.create_callback(_on_js_player)
	var on_mode = JavaScriptBridge.create_callback(_on_js_mode)
	var on_joined = JavaScriptBridge.create_callback(_on_js_joined)
	var on_match = JavaScriptBridge.create_callback(_on_js_match)
	var on_msg = JavaScriptBridge.create_callback(_on_js_message)
	var on_transport = JavaScriptBridge.create_callback(_on_js_transport)
	var on_left = JavaScriptBridge.create_callback(_on_js_left)
	var on_err = JavaScriptBridge.create_callback(_on_js_error)
	_js_callbacks = [on_init, on_player, on_mode, on_joined, on_match, on_msg, on_transport, on_left, on_err]

	# Wire JSON-serialized callbacks so GDScript always receives clean Dictionaries/Variants.
	win.__orzGodotDispatch = JavaScriptBridge.create_callback(_on_js_dispatch)
	_js_callbacks.append(win.__orzGodotDispatch)

	JavaScriptBridge.eval("""
		(function () {
			if (!window.ORZ || window.__orzGodotBound) return;
			window.__orzGodotBound = true;
			function forward(evt, payload) {
				try {
					window.__orzGodotDispatch(evt, JSON.stringify(payload === undefined ? null : payload));
				} catch (e) {
					console.error('[OrzSDK] forward error:', e);
				}
			}
			window.ORZ.on('init', function (d) { forward('init', d); });
			window.ORZ.on('player', function (d) { forward('player', d); });
			window.ORZ.on('mode', function (d) { forward('mode', d); });
			window.ORZ.on('net:joined', function (d) { forward('net:joined', d); });
			window.ORZ.on('net:match', function (d) { forward('net:match', d); });
			window.ORZ.on('net:message', function (d) { forward('net:message', d); });
			window.ORZ.on('net:transport', function (d) { forward('net:transport', d); });
			window.ORZ.on('net:left', function () { forward('net:left', null); });
			window.ORZ.on('net:error', function (d) { forward('net:error', d); });
			window.ORZ.ready().then(function (snap) { forward('init', snap); });
		})();
	""", true)


func _on_js_dispatch(args: Array) -> void:
	if args.size() < 2:
		return
	var evt := str(args[0])
	var parsed: Variant = JSON.parse_string(str(args[1]))
	match evt:
		"init":
			if parsed is Dictionary:
				_initialized = true
				_player = parsed.get("player", {})
				_high_score = int(parsed.get("highScore", 0))
				_mode = str(parsed.get("urlMode", "solo"))
				var kv = parsed.get("storage", {})
				if kv is Dictionary:
					_local_storage = kv
				var m = parsed.get("match", null)
				if m is Dictionary:
					_match_info = m
				_transport = str(parsed.get("transport", "relay"))
				emit_signal("initialized", parsed)
		"player":
			if parsed is Dictionary:
				_player = parsed
				emit_signal("player_changed", _player)
		"mode":
			_mode = str(parsed)
			emit_signal("mode_changed", _mode)
		"net:joined":
			if parsed is Dictionary:
				var m = parsed.get("match", {})
				if m is Dictionary:
					_match_info = m
				_transport = str(parsed.get("transport", _transport))
				emit_signal("match_joined", _match_info, _transport)
		"net:match":
			if parsed is Dictionary:
				_match_info = parsed
				emit_signal("match_updated", _match_info)
		"net:message":
			if parsed is Dictionary:
				emit_signal("peer_message", str(parsed.get("from", "")), parsed.get("payload", null))
		"net:transport":
			_transport = str(parsed)
			emit_signal("transport_changed", _transport)
		"net:left":
			_match_info = {}
			_transport = "relay"
			emit_signal("match_left")
		"net:error":
			var msg := str(parsed.get("message", "Multiplayer error")) if parsed is Dictionary else str(parsed)
			emit_signal("net_error", msg)


# Kept for reference compatibility with create_callback array above.
func _on_js_init(_args: Array) -> void: pass
func _on_js_player(_args: Array) -> void: pass
func _on_js_mode(_args: Array) -> void: pass
func _on_js_joined(_args: Array) -> void: pass
func _on_js_match(_args: Array) -> void: pass
func _on_js_message(_args: Array) -> void: pass
func _on_js_transport(_args: Array) -> void: pass
func _on_js_left(_args: Array) -> void: pass
func _on_js_error(_args: Array) -> void: pass


func _eval_call(js_body: String) -> void:
	if not _is_web:
		return
	JavaScriptBridge.eval("if (window.ORZ) { " + js_body + " }", true)


# ── Offline & HUD API ─────────────────────────────────────────────────────────

func set_score(score: int) -> void:
	_eval_call("window.ORZ.setScore(" + str(maxi(0, score)) + ");")


func set_high_score(score: int) -> void:
	var clean := maxi(0, score)
	if clean > _high_score:
		_high_score = clean
	_eval_call("window.ORZ.setHighScore(" + str(clean) + ");")


## stats: Array of Dictionaries, e.g. [{ "label": "Wave", "value": "3" }]
func set_stats(stats: Array) -> void:
	var encoded := JSON.stringify(stats)
	_eval_call("window.ORZ.setStats(" + encoded + ");")


func play_sfx(sfx_name: String) -> void:
	_eval_call("window.ORZ.playSfx(" + JSON.stringify(sfx_name) + ");")


func save_data(key: String, value: Variant) -> void:
	_local_storage[key] = value
	_eval_call("window.ORZ.storage.set(" + JSON.stringify(key) + ", " + JSON.stringify(value) + ");")


func load_data(key: String, default_value: Variant = null) -> Variant:
	if _local_storage.has(key):
		return _local_storage[key]
	return default_value


func remove_data(key: String) -> void:
	_local_storage.erase(key)
	_eval_call("window.ORZ.storage.remove(" + JSON.stringify(key) + ");")


func get_player() -> Dictionary:
	return _player.duplicate(true)


func get_high_score() -> int:
	return _high_score


func get_mode() -> String:
	return _mode


func is_ready() -> bool:
	return _initialized


# ── Online 1v1 Multiplayer API (WebRTC P2P + SSE + Durable Match State) ──────

func create_room(initial_state: Dictionary = {}) -> void:
	_eval_call("window.ORZ.net.createRoom(" + JSON.stringify(initial_state) + ").catch(function(e){ console.error(e); });")


func join_room(match_id: String) -> void:
	_eval_call("window.ORZ.net.joinRoom(" + JSON.stringify(match_id) + ").catch(function(e){ console.error(e); });")


func leave_room() -> void:
	_match_info = {}
	_eval_call("window.ORZ.net.leaveRoom();")


## Ultra-low-latency (~25ms WebRTC P2P, auto SSE relay fallback) message to opponent.
func send_fast(payload: Variant) -> void:
	_eval_call("window.ORZ.net.send(" + JSON.stringify(payload) + ");")


## Coalesced high-frequency snapshot (safe for 15-30 Hz position sync on relay).
func send_snapshot(channel: String, payload: Variant) -> void:
	_eval_call("window.ORZ.net.sendSnapshot(" + JSON.stringify(channel) + ", " + JSON.stringify(payload) + ");")


## Atomic durable SQLite state merge so reloads/rejoins restore the match.
func patch_state(state_patch: Dictionary, status: String = "") -> void:
	var opts := {}
	if status != "":
		opts["status"] = status
	_eval_call("window.ORZ.net.setState(" + JSON.stringify(state_patch) + ", " + JSON.stringify(opts) + ");")


## Mark match finished. winner_role: "host", "guest", or "draw".
func finish_match(winner_role: String, final_patch: Dictionary = {}) -> void:
	_eval_call("window.ORZ.net.finishMatch(" + JSON.stringify(winner_role) + ", " + JSON.stringify(final_patch) + ");")


func set_invite_bar_open(open: bool) -> void:
	_eval_call("window.ORZ.net.setInviteBarOpen(" + ("true" if open else "false") + ");")


func is_online_match() -> bool:
	return _match_info.has("matchId") and str(_match_info.get("matchId", "")) != ""


func get_role() -> String:
	return str(_match_info.get("role", ""))


func is_host() -> bool:
	return get_role() == "host"


func get_match() -> Dictionary:
	return _match_info.duplicate(true)


func get_transport() -> String:
	return _transport
