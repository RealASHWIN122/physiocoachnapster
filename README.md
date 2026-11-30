# Maya Lin — Empathetic AI Physiotherapy & Mobility Coach
### Napster API Ignite Hackathon (Microsoft Ignite 2026)

Maya Lin is a multimodal **Preventive Mobility & Movement Guide** built on the **Napster Companion API**. It pairs client-side **MediaPipe 3D Pose Landmarker** biomechanics with a real-time lip-synced **Napster WebRTC Companion Avatar**, scripted one-question-at-a-time empathetic triage, **implicit client tool calling** (`play_exercise_video`), **pre-runtime Vision-Language Model (VLM) timestamped video synchronization** via `instance.sendCommand(...)`, and **persistent cross-session memory** (`externalClientId`).

---

## 1. Key Napster API Capabilities Leveraged

| Napster API Feature | How Maya Lin Uses It |
| :--- | :--- |
| **WebRTC Video Presence + `shimmer` Voice** | Real-time lip-synced video avatar (`NapsterCompanionApiSdk.init(tokenFetcher, options)`) passing an async token-fetcher function so the single-use WebRTC token is minted after microphone permission is granted. |
| **Dynamic Session Profiles (`externalClientProfile`)** | Injects measured MediaPipe 3D joint angles (`trunkLeanAngle`, `wristToShoulderElevation`, `kneeValgusAngle`) and condition-specific `follow_up_script` into `POST /public/agents/{agentId}/connections`. |
| **Custom `initialSpeech`** | Warmly validates the patient's exact movement struggle and asks Question #1 of the triage script immediately on WebRTC connection. |
| **Implicit Client Tool Calling (`onData` / `function_implicitly_called`)** | Listens on `onData` for `message.event === "function_implicitly_called"` (`play_exercise_video`), launches the side-by-side HTML5 `<video>` player, and acknowledges completion via `instance.sendCommand({ type: DataChannelMessageType.FUNCTION_CALL_OUTPUT, data: { call_id, output } })`. |
| **Real-Time VLM Timestamp Sync (`instance.sendCommand`)** | Disables `features.inactiveTimeout: { enabled: false }` so silent video watching never drops commands; `<video ontimeupdate>` sends `{ type: DataChannelMessageType.SEND_MESSAGE, data: { role: "user", content: "[VIDEO_TIMESTAMP 2.0s]..." } }`. |
| **Persistent Cross-Session Memory (`externalClientId`)** | Enforces strict `^[A-Za-z0-9_-]{1,32}$` validation on `externalClientId`; clicking **"Start Follow-Up Session (Test Memory)"** calls `instance.destroy()` and reconnects with the same `externalClientId`. |
| **Safety & Compliance Controls** | Enables `features.disclaimer` (`"AI mobility guide — not a substitute for professional medical diagnosis."`), `features.screenShare: { enabled: true }`, and enforces immediate red-flag medical escalation if numbness, tingling, radiating pain, or acute trauma is reported. |

---

## 2. Monorepo Directory Structure

```text
napsterhackathon/
├── backend/
│   ├── .env.example              # Environment template (NAPSTER_API_KEY, NAPSTER_AGENT_ID, PORT=3001)
│   ├── package.json              # Express, cors, dotenv, and `npm run setup-agent`
│   ├── setupAgent.js             # Provisions Companion ("Maya Lin"), implicit tool, and Omniagent
│   ├── server.js                 # POST /api/setup-agent and POST /api/connections WebRTC token proxy
│   └── data/
│       └── conditions.json       # Biomechanical struggle classifications & 3-step empathetic triage scripts
├── frontend/
│   ├── package.json              # React, Vite, Tailwind, @touchcastllc/napster-companion-api, @mediapipe/tasks-vision, @reduxjs/toolkit
│   ├── vite.config.js            # Proxies /api to http://localhost:3001
│   ├── public/
│   │   ├── cues/                 # Pre-computed VLM timestamped visual cue JSON files
│   │   │   ├── bird_dog_cues.json
│   │   │   ├── cat_cow_cues.json
│   │   │   └── wall_angels_cues.json
│   │   └── videos/               # H.264 MP4 reference corrective exercise videos
│   │       ├── bird_dog.mp4
│   │       ├── cat_cow.mp4
│   │       └── wall_angels.mp4
│   └── src/
│       ├── store.js              # Redux Toolkit store for pose metrics, triage stage, and VLM cue logs
│       ├── utils/poseMath.js     # MediaPipe 33-landmark joint angle math & 1-click sample patient presets
│       ├── components/
│       │   ├── PoseAnalyzer.jsx      # Stage 1: 1-Click Sample Patient Presets, Upload, Webcam + MediaPipe Canvas
│       │   └── ConsultationRoom.jsx  # Stage 2: Napster WebRTC SDK + Triage + VLM-Synced HTML5 Video Player
│       ├── App.jsx
│       └── main.jsx
└── scripts/
    ├── annotate_videos.py        # OpenCV + VLM pre-runtime video frame sampler (1 frame / 2s -> cues.json)
    ├── generate_sample_videos.py # Generates browser-ready H.264 MP4 exercise videos in frontend/public/videos/
    └── requirements.txt
```

---

## 3. Quickstart & Exact Commands

### Step 1: Pre-Runtime VLM Video Annotation (Optional — Pre-Populated Out of the Box)
Reference exercise MP4s (`bird_dog.mp4`, `cat_cow.mp4`, `wall_angels.mp4`) and rich VLM cue files (`frontend/public/cues/*_cues.json`) are already pre-generated. To re-generate sample MP4s or run the OpenCV + Vision-Language Model annotator on any exercise MP4:

```bash
# Install Python dependencies
pip install -r scripts/requirements.txt

# (Optional) Regenerate sample H.264 exercise MP4 videos
python3 scripts/generate_sample_videos.py

# Run the VLM Video Annotator (samples 1 frame every 2 seconds as base64 JPEG)
export OPENAI_API_KEY="your_vlm_api_key"
python3 scripts/annotate_videos.py \
  --video frontend/public/videos/bird_dog.mp4 \
  --exercise-id bird_dog \
  --name "Quadruped Bird-Dog" \
  --interval 2.0
```

### Step 2: Configure Backend & Provision the Napster Omniagent
```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` and set your `NAPSTER_API_KEY`:
```env
NAPSTER_API_KEY=your_actual_napster_api_key
NAPSTER_AGENT_ID=
PORT=3001
```

Provision the **Maya Lin** Companion persona (`POST /companions`), the implicit `play_exercise_video` tool (`POST /functions` with `flow: "implicit"`), and the Omniagent (`POST /agents` with `voice: "shimmer"`):
```bash
npm run setup-agent
```
Copy the printed `Agent ID` into `backend/.env` as `NAPSTER_AGENT_ID=<agentId>`.

### Step 3: Launch Backend & Frontend Servers
Open two terminals:

**Terminal 1 — Express Backend (`http://localhost:3001`):**
```bash
cd backend
npm start
```

**Terminal 2 — React + Vite Frontend (`http://localhost:5173`):**
```bash
cd frontend
npm install
npm run dev
```

---

## 4. Zero-Setup Judge Demo Walkthrough
1. **1-Click Sample Patient Presets:** On the **Pose Analysis Stage**, click any of the 3 sample patient cards (*Forward Bend Lumbar Overload*, *Overhead Reach Scapular Shrug*, or *Squat Medial Knee Valgus*) — or upload an MP4 / use your webcam.
2. **Inspect Real-Time MediaPipe Telemetry:** Watch the 33-point skeleton overlay and live joint angle gauges (`Trunk Lean Angle`, `Wrist-to-Shoulder Elevation`, `Knee Valgus Angle`).
3. **Start Consultation with Maya:** Click **"Start Consultation with Maya"** to mint a single-use WebRTC connection token with `externalClientId` and `externalClientProfile`.
4. **1-by-1 Empathetic Triage & Red-Flag Safety Test:** Answer the 3 scripted triage questions one at a time (or click **"Test Red-Flag Symptom Stop"** to verify Maya halts exercises when nerve/trauma symptoms are reported).
5. **Implicit Tool Call & VLM Timestamp Coaching:** When triage completes, `play_exercise_video` launches the side-by-side HTML5 `<video>` player. As playback crosses `2.0s`, `4.0s`, `6.0s`, and `8.0s`, `<video ontimeupdate>` injects `[VIDEO_TIMESTAMP ...]` cues via `instance.sendCommand(...)`.
6. **Cross-Session Memory Proof:** Click **"Start Follow-Up Session (Test Memory)"** in the top-right corner to call `instance.destroy()` and reconnect with the same `externalClientId`.
