# ORZ Games SDK — Unity WebGL Package

Drop-in Unity Package Manager (UPM) package + WebGL Template for exporting **Unity** games (both **Offline** and **Online 1v1**) to **ORZ Games**.

## 1. Install in Unity

- **Option A (UPM):** In Unity → **Window → Package Manager → `+` → Add package from disk…** → select `plugins/unity/OrzGamesSDK/package.json`.
- **Option B (Copy):** Copy `plugins/unity/OrzGamesSDK/` into your project's `Assets/Plugins/OrzGamesSDK/`.
- **WebGL Template (recommended):** Copy `WebGLTemplates/ORZ` into `Assets/WebGLTemplates/ORZ`, then select **ORZ** under **Project Settings → Player → WebGL → Resolution and Presentation → WebGL Template**.

### Crucial Unity WebGL Build Settings
In **Project Settings → Player → WebGL → Publishing Settings**:
- Set **Compression Format** to **`Disabled`** *(recommended — production Nginx compresses automatically with gzip)*, **OR** check **`Decompression Fallback`** if you use Gzip/Brotli.

## 2. Offline Game Example (C#)

```csharp
using UnityEngine;
using OrzGames;

public class GameController : MonoBehaviour
{
    private int _score;

    private void Start()
    {
        OrzSDK.Instance.OnInitialized += info =>
        {
            Debug.Log($"Player: {info.player?.username}, Best: {info.highScore}");
            string savedLevel = OrzSDK.Instance.LoadString("level", "1");
            Debug.Log($"Loaded level: {savedLevel}");
        };
    }

    public void AddPoints(int points)
    {
        _score += points;
        OrzSDK.Instance.SetScore(_score);
        OrzSDK.Instance.SetStats(
            new OrzStat("Level", "2"),
            new OrzStat("HP", "3/3")
        );
    }

    public void OnGameOver()
    {
        OrzSDK.Instance.SetHighScore(_score);
        OrzSDK.Instance.SaveString("level", "2");
        OrzSDK.Instance.PlaySfx("gameover");
    }
}
```

## 3. Online 1v1 Game Example (C#)

No Photon/Mirror server needed — ORZ Games provides **Invite Links, Chat Invites, Host/Guest Roles, Durable SQLite State, and ~25ms WebRTC P2P DataChannel**!

```csharp
using UnityEngine;
using OrzGames;

public class OnlineDuelController : MonoBehaviour
{
    private void Start()
    {
        var sdk = OrzSDK.Instance;
        sdk.OnMatchJoined += (match, transport) =>
        {
            Debug.Log($"Joined {match.matchId} as {match.role} ({transport})");
        };
        sdk.OnPeerMessageJson += envelopeJson =>
        {
            // envelopeJson is {"from":"host"|"guest","payload":...}
            Debug.Log($"Received live P2P packet: {envelopeJson}");
        };
        sdk.OnTransportChanged += mode => Debug.Log($"Transport upgraded to: {mode}");
    }

    public void SendMove(int x, int y)
    {
        // ~25ms WebRTC P2P (auto SSE relay fallback)
        OrzSDK.Instance.SendFast($"{{\"t\":\"move\",\"x\":{x},\"y\":{y}}}");
    }

    public void SyncStateSnapshot(float x, float y)
    {
        // Coalesced high-frequency snapshot
        OrzSDK.Instance.SendSnapshot("pos", $"{{\"x\":{x:F2},\"y\":{y:F2}}}");
    }

    public void EndMatch(string winnerRole)
    {
        // "host", "guest", or "draw"
        OrzSDK.Instance.FinishMatch(winnerRole, $"{{\"winner\":\"{winnerRole}\"}}");
    }
}
```

## 4. Export & Import into ORZ Games

1. Build WebGL in Unity into a folder, e.g. `~/exports/my-unity-game/`.
2. Run one command in the ORZ Games repo:
   ```bash
   # Offline game:
   npm run game:import -- --src ~/exports/my-unity-game --id my-unity-game --title "My Unity Game" --engine Unity --mode offline

   # Online 1v1 (or Solo + Online):
   npm run game:import -- --src ~/exports/my-unity-game --id my-unity-game --title "My Unity Game" --engine Unity --mode both
   ```
3. Run `npm run game:validate` and `npm run dev` to test immediately!
