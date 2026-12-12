# ORZ Games SDK — Godot 4 Plugin

Zero-server drop-in plugin for exporting **Godot 4** games (both **Offline** and **Online 1v1**) to **ORZ Games**.

## 1. Install in Godot 4

1. Copy `addons/orz_sdk` into your Godot project's `res://addons/orz_sdk/`.
2. In Godot: **Project → Project Settings → Plugins → Enable `ORZ Games SDK`**.
   This automatically registers the global `OrzSDK` autoload singleton.
3. In **Project → Export → Web → HTML → Head Include**, add:
   ```html
   <script src="/sdk/orz-sdk.js"></script>
   ```
   *(If you import via `npm run game:import`, this script tag is injected automatically!)*

## 2. Offline Game Example (GDScript)

```gdscript
extends Node2D

var score := 0

func _ready() -> void:
	OrzSDK.initialized.connect(_on_orz_ready)

func _on_orz_ready(info: Dictionary) -> void:
	var best: int = info.get("highScore", 0)
	var unlocked_level: int = int(OrzSDK.load_data("level", 1))
	print("Welcome ", OrzSDK.get_player().get("username"), " | Best: ", best, " | Level: ", unlocked_level)

func add_points(points: int) -> void:
	score += points
	OrzSDK.set_score(score)
	OrzSDK.set_stats([
		{ "label": "Wave", "value": "3" },
		{ "label": "Combo", "value": "x4" },
	])

func on_game_over() -> void:
	OrzSDK.set_high_score(score)
	OrzSDK.save_data("level", 2)
```

## 3. Online 1v1 Game Example (GDScript)

ORZ Games handles **Invite Links, Chat Invites, Authoritative Host/Guest Roles, Rejoin Recovery, and ~25ms WebRTC P2P DataChannel** for you — no external game server needed!

```gdscript
extends Node2D

func _ready() -> void:
	OrzSDK.match_joined.connect(_on_match_joined)
	OrzSDK.match_updated.connect(_on_match_updated)
	OrzSDK.peer_message.connect(_on_peer_message)
	OrzSDK.transport_changed.connect(func(mode: String): print("Transport:", mode)) # "p2p" or "relay"

func _on_match_joined(match_info: Dictionary, transport: String) -> void:
	print("Joined room ", match_info["matchId"], " as ", match_info["role"], " via ", transport)
	# Host runs authoritative simulation or takes turn 1; Guest sends inputs.

func _on_match_updated(match_info: Dictionary) -> void:
	if match_info.get("guestUsername") != null:
		print("Opponent joined: ", match_info["guestUsername"])

func send_player_input(dir: Vector2) -> void:
	# Instant ~25ms WebRTC P2P packet (falls back to SSE relay automatically)
	OrzSDK.send_fast({ "t": "input", "x": dir.x, "y": dir.y })

func sync_positions_host(host_pos: Vector2, guest_pos: Vector2) -> void:
	# High-frequency coalesced snapshot (never piles up HTTP requests on relay)
	OrzSDK.send_snapshot("pos", { "hx": host_pos.x, "hy": host_pos.y, "gx": guest_pos.x, "gy": guest_pos.y })

func _on_peer_message(from_role: String, payload: Variant) -> void:
	if payload is Dictionary and payload.get("t") == "input":
		# Apply opponent input...
		pass

func on_match_won(winner_role: String) -> void:
	# Durable state save in SQLite ("host", "guest", or "draw")
	OrzSDK.finish_match(winner_role, { "winner": winner_role })
```

## 4. Export & Import into ORZ Games

1. Export from Godot (`Export → Web`) into a folder, e.g. `~/exports/my-godot-game/`.
2. Run one command in the ORZ Games repo:
   ```bash
   # Offline game:
   npm run game:import -- --src ~/exports/my-godot-game --id my-godot-game --title "My Godot Game" --engine Godot --mode offline

   # Online 1v1 (or Solo + Online):
   npm run game:import -- --src ~/exports/my-godot-game --id my-godot-game --title "My Godot Game" --engine Godot --mode both
   ```
3. Run `npm run game:validate` and `npm run dev` — your game automatically appears on the Hub with COOP/COEP headers enabled for WASM threads!
