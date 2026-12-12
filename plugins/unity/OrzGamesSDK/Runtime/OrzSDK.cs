using System;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;

namespace OrzGames
{
    [Serializable]
    public struct OrzStat
    {
        public string label;
        public string value;

        public OrzStat(string label, string value)
        {
            this.label = label;
            this.value = value;
        }
    }

    [Serializable]
    public class OrzPlayer
    {
        public string username;
        public string userId;
        public string displayName;
        public string avatar;
    }

    [Serializable]
    public class OrzMatchInfo
    {
        public string matchId;
        public string role; // "host" or "guest"
        public string hostUsername;
        public string guestUsername;
        public string status; // "waiting" | "playing" | "finished" | "abandoned"
        public string inviteLink;
    }

    [Serializable]
    public class OrzInitPayload
    {
        public string gameId;
        public string title;
        public OrzPlayer player;
        public int highScore;
        public string multiplayerMode;
        public string urlMode;
        public string transport;
        public OrzMatchInfo match;
        public bool isEmbedded;
    }

    [Serializable]
    public class OrzJoinedWrapper
    {
        public OrzMatchInfo match;
        public string transport;
    }

    /// <summary>
    /// Drop-in singleton bridging Unity WebGL (Offline & Online 1v1) to the ORZ Games Hub.
    /// Automatically uses safe PlayerPrefs/Editor mocks when playing inside the Unity Editor.
    /// </summary>
    public sealed class OrzSDK : MonoBehaviour
    {
        private static OrzSDK _instance;

        public static OrzSDK Instance
        {
            get
            {
                if (_instance == null)
                {
                    var go = new GameObject("OrzSDKBridge");
                    DontDestroyOnLoad(go);
                    _instance = go.AddComponent<OrzSDK>();
                }
                return _instance;
            }
        }

        public event Action<OrzInitPayload> OnInitialized;
        public event Action<OrzPlayer> OnPlayerChanged;
        public event Action<string> OnModeChanged;
        public event Action<OrzMatchInfo, string> OnMatchJoined;
        public event Action<OrzMatchInfo> OnMatchUpdated;
        /// <summary>Raw JSON envelope `{ "from": "host"|"guest", "payload": ... }`.</summary>
        public event Action<string> OnPeerMessageJson;
        public event Action<string> OnTransportChanged;
        public event Action OnMatchLeft;
        public event Action<string> OnNetError;

        public bool IsReady { get; private set; }
        public OrzPlayer Player { get; private set; } = new OrzPlayer();
        public int HighScore { get; private set; }
        public string Mode { get; private set; } = "solo";
        public OrzMatchInfo CurrentMatch { get; private set; }
        public string Transport { get; private set; } = "relay";
        public bool IsOnlineMatch => CurrentMatch != null && !string.IsNullOrEmpty(CurrentMatch.matchId);
        public bool IsHost => IsOnlineMatch && CurrentMatch.role == "host";

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] private static extern void OrzSDK_InitBridge(string goName);
        [DllImport("__Internal")] private static extern void OrzSDK_SetScore(int score);
        [DllImport("__Internal")] private static extern void OrzSDK_SetHighScore(int score);
        [DllImport("__Internal")] private static extern void OrzSDK_SetStatsJson(string statsJson);
        [DllImport("__Internal")] private static extern void OrzSDK_PlaySfx(string name);
        [DllImport("__Internal")] private static extern void OrzSDK_SaveString(string key, string value);
        [DllImport("__Internal")] private static extern string OrzSDK_LoadString(string key, string fallback);
        [DllImport("__Internal")] private static extern void OrzSDK_RemoveKey(string key);
        [DllImport("__Internal")] private static extern void OrzSDK_CreateRoom(string initialStateJson);
        [DllImport("__Internal")] private static extern void OrzSDK_JoinRoom(string matchId);
        [DllImport("__Internal")] private static extern void OrzSDK_LeaveRoom();
        [DllImport("__Internal")] private static extern void OrzSDK_SendFast(string payloadJson);
        [DllImport("__Internal")] private static extern void OrzSDK_SendSnapshot(string channel, string payloadJson);
        [DllImport("__Internal")] private static extern void OrzSDK_PatchState(string patchJson, string status);
        [DllImport("__Internal")] private static extern void OrzSDK_FinishMatch(string winnerRole, string finalPatchJson);
        [DllImport("__Internal")] private static extern void OrzSDK_SetInviteBarOpen(int open);
#endif

        private void Awake()
        {
            if (_instance != null && _instance != this)
            {
                Destroy(gameObject);
                return;
            }
            _instance = this;
            DontDestroyOnLoad(gameObject);

#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_InitBridge(gameObject.name);
#else
            IsReady = true;
            Player = new OrzPlayer { username = "unity_editor", displayName = "Unity Editor" };
            HighScore = PlayerPrefs.GetInt("orz:editor:highscore", 0);
            OnInitialized?.Invoke(new OrzInitPayload
            {
                gameId = "unity-editor",
                title = Application.productName,
                player = Player,
                highScore = HighScore,
                multiplayerMode = "both",
                urlMode = Mode,
                transport = Transport,
                isEmbedded = false,
            });
#endif
        }

        // ── Offline & HUD API ────────────────────────────────────────────────

        public void SetScore(int score)
        {
            var clean = Mathf.Max(0, score);
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_SetScore(clean);
#else
            Debug.Log($"[OrzSDK Editor] SetScore({clean})");
#endif
        }

        public void SetHighScore(int score)
        {
            var clean = Mathf.Max(0, score);
            if (clean > HighScore) HighScore = clean;
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_SetHighScore(clean);
#else
            PlayerPrefs.SetInt("orz:editor:highscore", HighScore);
            Debug.Log($"[OrzSDK Editor] SetHighScore({clean})");
#endif
        }

        public void SetStats(params OrzStat[] stats)
        {
            if (stats == null) return;
            var sb = new StringBuilder("[");
            for (int i = 0; i < stats.Length; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append("{\"label\":\"").Append(EscapeJson(stats[i].label))
                  .Append("\",\"value\":\"").Append(EscapeJson(stats[i].value)).Append("\"}");
            }
            sb.Append(']');
            SetStatsJson(sb.ToString());
        }

        public void SetStatsJson(string statsJson)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_SetStatsJson(statsJson ?? "[]");
#else
            Debug.Log($"[OrzSDK Editor] SetStats({statsJson})");
#endif
        }

        public void PlaySfx(string sfxName)
        {
            if (string.IsNullOrEmpty(sfxName)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_PlaySfx(sfxName);
#endif
        }

        public void SaveString(string key, string value)
        {
            if (string.IsNullOrEmpty(key)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_SaveString(key, value ?? "");
#else
            PlayerPrefs.SetString("orz:editor:" + key, value ?? "");
#endif
        }

        public string LoadString(string key, string fallback = "")
        {
            if (string.IsNullOrEmpty(key)) return fallback;
#if UNITY_WEBGL && !UNITY_EDITOR
            return OrzSDK_LoadString(key, fallback ?? "");
#else
            return PlayerPrefs.GetString("orz:editor:" + key, fallback ?? "");
#endif
        }

        public void RemoveKey(string key)
        {
            if (string.IsNullOrEmpty(key)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_RemoveKey(key);
#else
            PlayerPrefs.DeleteKey("orz:editor:" + key);
#endif
        }

        // ── Online 1v1 Multiplayer API ───────────────────────────────────────

        public void CreateRoom(string initialStateJson = "{}")
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_CreateRoom(initialStateJson ?? "{}");
#else
            Debug.Log($"[OrzSDK Editor] CreateRoom({initialStateJson})");
#endif
        }

        public void JoinRoom(string matchId)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_JoinRoom(matchId ?? "");
#else
            Debug.Log($"[OrzSDK Editor] JoinRoom({matchId})");
#endif
        }

        public void LeaveRoom()
        {
            CurrentMatch = null;
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_LeaveRoom();
#else
            OnMatchLeft?.Invoke();
#endif
        }

        /// <summary>Send an immediate ~25ms WebRTC P2P message (falls back to SSE relay automatically).</summary>
        public void SendFast(string payloadJson)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_SendFast(payloadJson ?? "{}");
#else
            Debug.Log($"[OrzSDK Editor] SendFast({payloadJson})");
#endif
        }

        /// <summary>Send a coalesced high-frequency snapshot (safe for 15-30 Hz position updates).</summary>
        public void SendSnapshot(string channel, string payloadJson)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_SendSnapshot(channel ?? "snap", payloadJson ?? "{}");
#endif
        }

        /// <summary>Atomically merge state into durable SQLite match storage for rejoin recovery.</summary>
        public void PatchState(string statePatchJson, string status = "")
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_PatchState(statePatchJson ?? "{}", status ?? "");
#endif
        }

        /// <summary>Mark match finished. winnerRole: "host", "guest", or "draw".</summary>
        public void FinishMatch(string winnerRole, string finalPatchJson = "{}")
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_FinishMatch(winnerRole ?? "", finalPatchJson ?? "{}");
#else
            Debug.Log($"[OrzSDK Editor] FinishMatch({winnerRole})");
#endif
        }

        public void SetInviteBarOpen(bool open)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            OrzSDK_SetInviteBarOpen(open ? 1 : 0);
#endif
        }

        // ── Internal callbacks invoked from OrzSDK.jslib via SendMessage ─────

        private void __OnOrzInit(string json)
        {
            var payload = JsonUtility.FromJson<OrzInitPayload>(json);
            if (payload == null) return;
            IsReady = true;
            if (payload.player != null) Player = payload.player;
            HighScore = payload.highScore;
            if (!string.IsNullOrEmpty(payload.urlMode)) Mode = payload.urlMode;
            if (!string.IsNullOrEmpty(payload.transport)) Transport = payload.transport;
            if (payload.match != null && !string.IsNullOrEmpty(payload.match.matchId)) CurrentMatch = payload.match;
            OnInitialized?.Invoke(payload);
        }

        private void __OnOrzPlayer(string json)
        {
            var p = JsonUtility.FromJson<OrzPlayer>(json);
            if (p == null) return;
            Player = p;
            OnPlayerChanged?.Invoke(p);
        }

        private void __OnOrzMode(string mode)
        {
            Mode = string.IsNullOrEmpty(mode) ? "solo" : mode;
            OnModeChanged?.Invoke(Mode);
        }

        private void __OnOrzMatchJoined(string json)
        {
            var wrapped = JsonUtility.FromJson<OrzJoinedWrapper>(json);
            if (wrapped == null || wrapped.match == null) return;
            CurrentMatch = wrapped.match;
            if (!string.IsNullOrEmpty(wrapped.transport)) Transport = wrapped.transport;
            OnMatchJoined?.Invoke(CurrentMatch, Transport);
        }

        private void __OnOrzMatchUpdated(string json)
        {
            var match = JsonUtility.FromJson<OrzMatchInfo>(json);
            if (match == null) return;
            CurrentMatch = match;
            OnMatchUpdated?.Invoke(CurrentMatch);
        }

        private void __OnOrzPeerMessage(string json)
        {
            OnPeerMessageJson?.Invoke(json);
        }

        private void __OnOrzTransport(string mode)
        {
            Transport = string.IsNullOrEmpty(mode) ? "relay" : mode;
            OnTransportChanged?.Invoke(Transport);
        }

        private void __OnOrzMatchLeft(string _)
        {
            CurrentMatch = null;
            Transport = "relay";
            OnMatchLeft?.Invoke();
        }

        private void __OnOrzNetError(string message)
        {
            OnNetError?.Invoke(message);
        }

        private static string EscapeJson(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            return raw.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\n", "\\n").Replace("\r", "");
        }
    }
}
