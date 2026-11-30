import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { provisionNapsterOmniagent } from './setupAgent.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;
const NAPSTER_BASE_URL = 'https://companion-api.napster.com/public';

app.use(cors());
app.use(express.json());

// Load biomechanical struggle & triage script database
const conditionsPath = path.join(__dirname, 'data', 'conditions.json');
function loadConditions() {
  const raw = fs.readFileSync(conditionsPath, 'utf-8');
  return JSON.parse(raw);
}

// Load pre-computed VLM timestamp cues for all corrective exercises so Maya has the full timestamp catalog
const cuesDirPath = path.join(__dirname, '..', 'frontend', 'public', 'cues');
function loadExerciseTimestampCatalog(exerciseIds = ['cat_cow', 'bird_dog', 'wall_angels']) {
  const catalog = {};
  for (const exId of exerciseIds) {
    try {
      const cueFile = path.join(cuesDirPath, `${exId}_cues.json`);
      if (fs.existsSync(cueFile)) {
        const parsed = JSON.parse(fs.readFileSync(cueFile, 'utf-8'));
        catalog[exId] = {
          name: parsed.name || exId,
          cues: (parsed.cues || []).map((c) => ({
            timestampSeconds: c.timestamp,
            visualCue: c.visual_cue,
          })),
        };
      }
    } catch (err) {
      console.warn(`[cues loader warning for ${exId}]:`, err.message);
    }
  }
  return catalog;
}

/**
 * GET /api/conditions
 * Returns the full conditions database for diagnostic preview.
 */
app.get('/api/conditions', (_req, res) => {
  try {
    const conditions = loadConditions();
    res.json({ conditions });
  } catch (error) {
    res.status(500).json({ error: 'Failed to load conditions.json', details: error.message });
  }
});

/**
 * POST /api/setup-agent
 * Proxies Omniagent provisioning (Companion + implicit play_exercise_video tool + Agent)
 * against https://companion-api.napster.com/public
 */
app.post('/api/setup-agent', async (req, res) => {
  try {
    const apiKey = req.headers['x-api-key'] || process.env.NAPSTER_API_KEY;
    const result = await provisionNapsterOmniagent(apiKey);
    if (result.agentId) {
      process.env.NAPSTER_AGENT_ID = result.agentId;
    }
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error.message,
      hint: 'Ensure NAPSTER_API_KEY is set in backend/.env or passed via X-Api-Key header.',
    });
  }
});

/**
 * Validates and sanitizes externalClientId to strictly match Napster API requirement:
 * ^[A-Za-z0-9_-]{1,32}$ (letters, numbers, underscores, and hyphens only, max 32 chars).
 */
const EXTERNAL_CLIENT_ID_REGEX = /^[A-Za-z0-9_-]{1,32}$/;
function sanitizeExternalClientId(rawId) {
  const cleaned = String(rawId || 'patient-maya-ignite-2026')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'patient-maya-ignite-2026';
}

/**
 * POST /api/connections
 * Mints a fresh single-use Napster WebRTC session token binding:
 * - externalClientId (persistent cross-session memory, matching ^[A-Za-z0-9_-]{1,32}$)
 * - externalClientProfile (MediaPipe metrics + condition-specific follow_up_script + exerciseTimestampCatalog)
 * - initialSpeech (warm, expressive validation + question #1 of the triage script)
 */
app.post('/api/connections', async (req, res) => {
  try {
    const {
      userId = 'patient-maya-ignite-2026',
      conditionKey = 'lumbar_flexion_compensation',
      measuredMetrics = {},
      isFollowUpSession = false,
    } = req.body || {};

    if (!EXTERNAL_CLIENT_ID_REGEX.test(String(userId))) {
      return res.status(400).json({
        error:
          'Invalid externalClientId format. Must match ^[A-Za-z0-9_-]{1,32}$ (letters, numbers, underscores, and hyphens only, max 32 characters).',
        sanitizedSuggestion: sanitizeExternalClientId(userId),
      });
    }
    const validExternalClientId = String(userId);

    const conditions = loadConditions();
    const condition = conditions[conditionKey] || conditions.lumbar_flexion_compensation;
    const exerciseTimestampCatalog = loadExerciseTimestampCatalog([
      'cat_cow',
      'bird_dog',
      'wall_angels',
    ]);

    // Build dynamic externalClientProfile injected into the Napster WebRTC session
    const externalClientProfile = {
      patientRole: 'Preventive Mobility Coaching Client',
      disclaimerAcknowledged: true,
      conditionKey,
      conditionLabel: condition.label,
      biomechanicalSummary: condition.biomechanical_summary,
      measuredMetrics,
      followUpScript: condition.follow_up_script,
      recommendedExercises: condition.recommended_exercises,
      exerciseTimestampCatalog,
      sessionMode: isFollowUpSession ? 'follow_up_memory_check' : 'initial_triage_and_coaching',
    };

    const firstQuestion = condition.follow_up_script[0];
    const initialSpeech = isFollowUpSession
      ? `Welcome back! It is so wonderful to see you again. Last time we worked on your ${condition.label} and practiced ${condition.recommended_exercises[0].replace('_', ' ')}. I have your live laptop camera, the YouTube reference, and the 2D stick-figure studio open on the right—step into your camera frame whenever you're ready!`
      : `Hi there! I'm Maya, your preventive mobility guide. I've opened your live laptop camera alongside the 2D stick-figure guide and YouTube reference on the right. Step into your camera frame so I can watch your real posture live—and while you get set up, tell me: ${firstQuestion}`;

    const connectionRequestPayload = {
      channelType: 'webrtc',
      externalClientId: validExternalClientId,
      externalClientProfile,
      initialSpeech,
    };

    const apiKey = process.env.NAPSTER_API_KEY;
    const agentId = process.env.NAPSTER_AGENT_ID;

    // Verify credentials are configured before calling the live Napster API
    if (
      !apiKey ||
      apiKey === 'your_napster_api_key_here' ||
      !agentId ||
      agentId === 'your_napster_agent_id_here'
    ) {
      return res.status(200).json({
        token: null,
        demoFallback: true,
        warning:
          'NAPSTER_API_KEY or NAPSTER_AGENT_ID is not configured in backend/.env. Returning full connection payload and condition script in interactive simulator mode until credentials are provided.',
        conditionKey,
        condition,
        connectionPayload: connectionRequestPayload,
      });
    }

    const napsterUrl = `${NAPSTER_BASE_URL}/agents/${encodeURIComponent(agentId)}/connections`;
    const response = await fetch(napsterUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': apiKey,
      },
      body: JSON.stringify(connectionRequestPayload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      return res.status(response.status).json({
        error: `Napster Companion API connection failed (${response.status})`,
        details: errorBody,
        conditionKey,
        condition,
        connectionPayload: connectionRequestPayload,
      });
    }

    const data = await response.json();
    const token = data.token || data.connectionToken || data.accessToken || data.id;

    return res.json({
      token,
      conditionKey,
      condition,
      connectionPayload: connectionRequestPayload,
      napsterResponse: data,
    });
  } catch (error) {
    console.error('[/api/connections Error]:', error);
    return res.status(500).json({
      error: 'Internal server error while creating Napster WebRTC connection',
      details: error.message,
    });
  }
});

app.listen(PORT, () => {
  console.log(`Napster Physio Coach Backend listening on http://localhost:${PORT}`);
});
