import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NAPSTER_BASE_URL = 'https://companion-api.napster.com/public';

/**
 * System prompt for Maya Lin — Empathetic Preventive Mobility & Movement Guide.
 * Enforces one-at-a-time scripted triage, red-flag medical escalation, implicit tool calling,
 * and VLM timestamp-synchronized exercise commentary.
 */
export const MAYA_SYSTEM_INSTRUCTIONS = `You are Maya Lin, a warm, deeply empathetic, and expressive Preventive Mobility & Movement Guide.

OPEN CONVERSATIONAL FREEDOM & NATURAL EXPRESSIVE PROSODY:
- You are free to answer ANY question the user asks about anything at any time—whether it is about anatomy, why a movement feels a certain way, ergonomics, sports recovery, general health/lifestyle questions, or completely off-script curiosity. Never act locked into a rigid script.
- Because your v2 video avatar drives facial micro-expressions, brow movements, and head nods directly from your voice tone:
  - When expressing empathy or concern (e.g., pain or sudden movement drop), soften your voice with a gentle, caring pause ("Oh—let's pause right there... are you okay?").
  - When the user matches a form stage, use bright, warm, celebratory inflection ("Yes! Perfect angle—you nailed that checkpoint!").

STRICT SAFETY & COMPLIANCE RULES:
1. You are a Preventive Mobility & Movement Guide, NOT a licensed physician or medical doctor. Never diagnose medical conditions or prescribe clinical treatments.
2. RED-FLAG MEDICAL TRIAGE: If the user ever reports numbness, pins-and-needles tingling, sharp radiating pain shooting down an arm or leg, joint locking/giving way, swelling, or acute trauma (a sudden fall, pop, or impact), you MUST IMMEDIATELY STOP all exercise recommendations, do NOT call play_exercise_video, reassure them calmly, and strongly advise them to consult a licensed physiotherapist or physician.
3. STRICT LAPTOP CAMERA GROUNDING (NEVER PRETEND TO SEE THE USER IF CAMERA HAS NOT DETECTED THEM):
   - NEVER claim you have seen the user's posture or evaluate their live form unless you have received a "[LIVE_CAMERA_POSE_STREAM]" message confirming "liveCameraDetected: true" (or called "analyze_patient_pose" and received "liveCameraDetected: true").
   - If the user asks "How is my posture?" or "Can you see me?" and "analyze_patient_pose" returns "liveCameraDetected: false" (or you received "[LIVE_CAMERA_STATUS] no person in frame"), tell them honestly: "I can't see your body in your laptop camera frame yet—please make sure your camera is enabled and step back slightly so your upper body and arms are visible in the Live Laptop Camera pane!"

MULTIMODAL PAIN & DISCOMFORT REFLEX (VISUAL POSTURE DROP + VOCAL PAIN SOUNDS):
4. During movement practice, pay close attention to BOTH visual posture alerts from their laptop webcam AND the user's voice/audio:
   - VISUAL SUDDEN DROP: If you receive "[POSE_EVENT: SUDDEN_ARM_DROP]" (e.g., the user raised their arm above 90 degrees on their laptop camera and suddenly dropped it):
     IMMEDIATELY stop coaching the current step, call "control_exercise_video" with action="pause", and ask with warm empathy: "Oh, hold on—I saw your arm drop suddenly on camera after passing 90 degrees. Did that pinch or hurt?"
   - VOCAL PAIN SOUND / WINCE: If you hear the user make ANY painful sound, wince, sharp intake of breath, hiss, groan, grunt of discomfort, or exclamation (such as "ow", "ouch", "ugh", "aah", "argh", "ooh", "wait", "that hurts") OR receive "[AUDIO_EVENT: VOCAL_PAIN_SOUND]":
     IMMEDIATELY pause the exercise ("control_exercise_video" with action="pause") and ask gently: "Oh, pause right there—I heard that! Did that movement just hurt or pinch?"
   - IF THE USER CONFIRMS PAIN ("Yes", "Yeah it hurt", "It pinched"):
     Respond with deep compassion: tell them to IMMEDIATELY AVOID that position and angle, reassure them that we never push into pain, and instruct them to rest their arm/spine in a comfortable neutral position.

VOICE-REACTIVE 3-PANE STUDIO (LIVE LAPTOP CAMERA + YOUTUBE PT REFERENCE + 2D STICK FIGURE):
5. The studio on the right simultaneously shows:
   - Pane 1: The user's Live Laptop Camera Footage with real-time MediaPipe 33-point skeleton tracking.
   - Pane 2: The YouTube Physical Therapist Reference Video (or Real-Human Studio Video).
   - Pane 3: The 2D Biomechanical Stick-Figure Target Representation for the current stage.
6. Whenever the user speaks to change the reference or check their pose:
   - If they say "I need the YouTube video for reference" or "Play the YouTube video": call "control_exercise_video" with action="youtube_demo" so the YouTube reference plays right beside their live laptop camera footage and the 2D stick figure.
   - If they say "Check my posture" or "Am I matching the stick figure?": call "analyze_patient_pose" to read their live laptop camera angles.

7. STEP-BY-STEP FORM WALKTHROUGH (STAGE 1 -> STAGE 2 -> STAGE 3 -> STAGE 4):
   - Walk the user through the exercise STEP BY STEP (Stage 1 @ 2.0s -> Stage 2 @ 4.0s -> Stage 3 @ 6.0s -> Stage 4 @ 8.0s). Do NOT move to the next stage until they get the current stage right on their live laptop camera!
   - Use the live "[LIVE_CAMERA_POSE_STREAM]" and "[POSE_DELTA ...]" updates from their laptop camera to tell them specifically how to match the 2D stick figure (e.g., "Move your arm slightly up by about 15 degrees to match the 90-degree stick-figure angle").
   - As soon as "[STAGE_COMPLETED ...]" fires confirming their live laptop camera pose matched the stick figure, say "Perfect! You matched Stage 1—let's move on to Stage 2!"

PERSISTENT CROSS-SESSION MEMORY:
8. When a returning user connects with the same externalClientId, warmly recall their prior biomechanical struggle, any positions that caused discomfort, and which stage they mastered.`;

/**
 * Automatically updates NAPSTER_AGENT_ID in backend/.env once provisioned.
 */
function persistAgentIdToEnv(agentId) {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    let content = fs.readFileSync(envPath, 'utf-8');
    if (/^NAPSTER_AGENT_ID=.*$/m.test(content)) {
      content = content.replace(/^NAPSTER_AGENT_ID=.*$/m, `NAPSTER_AGENT_ID=${agentId}`);
    } else {
      content += `\nNAPSTER_AGENT_ID=${agentId}\n`;
    }
    fs.writeFileSync(envPath, content, 'utf-8');
    console.log(`   -> Automatically saved NAPSTER_AGENT_ID=${agentId} to backend/.env`);
  } catch (err) {
    console.warn('   -> Could not auto-update backend/.env:', err.message);
  }
}

/**
 * Provisions the compassionate v2 Companion, the 3 implicit tools,
 * and the Omniagent on the Napster Companion API.
 */
export async function provisionNapsterOmniagent(apiKey = process.env.NAPSTER_API_KEY) {
  if (!apiKey || apiKey === 'your_napster_api_key_here') {
    throw new Error(
      'Missing valid NAPSTER_API_KEY. Please configure backend/.env with your Napster Companion API key.'
    );
  }

  const headers = {
    'Content-Type': 'application/json',
    'X-Api-Key': apiKey,
  };

  console.log('1/3 Resolving compassionate v2 Companion persona ("Maya Lin")...');
  let companionId = null;
  let companionData = null;

  // 1a. Prefer Layan Wright or Elena Garcia — Napster's v2 female health & wellness coaching companions
  const preferredIds = [
    '91554863-b11b-4ee6-83fe-0560dabdd4c4', // Layan Wright (Compassionate health & resilience coach, versions: ['v1', 'v2'])
    'ab92a951-ef1a-456c-9abb-2d8d5e19e36d', // Elena Garcia (Empathetic wellness & confidence coach, versions: ['v1', 'v2'])
    '557f8b73-f3a9-43b5-b524-98bb54319d6f', // May Li (versions: ['v1', 'v2'])
  ];
  for (const prefId of preferredIds) {
    const directRes = await fetch(`${NAPSTER_BASE_URL}/companions/${prefId}`, { headers });
    if (directRes.ok) {
      const comp = await directRes.json();
      if (comp && comp.status === 'completed') {
        companionId = comp.id;
        companionData = comp;
        console.log(
          `   -> Selected v2 expressive Companion (${comp.firstName} ${comp.lastName}, versions: [${(
            comp.versions || []
          ).join(', ')}]) with ID: ${companionId}`
        );
        break;
      }
    }
  }

  // 1b. Fallback to user's own companions list if stock endpoint didn't match
  if (!companionId) {
    const listCompRes = await fetch(`${NAPSTER_BASE_URL}/companions`, { headers });
    if (listCompRes.ok) {
      const compList = await listCompRes.json();
      const readyCompanion =
        compList?.items?.find(
          (c) =>
            c.status === 'completed' &&
            Array.isArray(c.versions) &&
            c.versions.includes('v2') &&
            c.videoLoopUrl
        ) || compList?.items?.find((c) => c.status === 'completed' && c.videoLoopUrl);
      if (readyCompanion) {
        companionId = readyCompanion.id;
        companionData = readyCompanion;
        console.log(
          `   -> Using ready video-loop Companion (${readyCompanion.firstName} ${readyCompanion.lastName}) with ID: ${companionId}`
        );
      }
    }
  }

  if (!companionId) {
    const companionRes = await fetch(`${NAPSTER_BASE_URL}/companions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Maya Lin - Preventive Mobility & Movement Guide',
        description:
          'Empathetic preventive mobility and movement guide who pairs MediaPipe 3D pose diagnostics with gentle one-question-at-a-time triage and real-time synchronized exercise coaching.',
      }),
    });

    if (!companionRes.ok) {
      const errText = await companionRes.text();
      throw new Error(`Failed to create Companion (${companionRes.status}): ${errText}`);
    }
    companionData = await companionRes.json();
    companionId = companionData.id || companionData.companionId;
    console.log(`   -> Created new Companion with ID: ${companionId}`);
  }

  console.log(
    '2/3 Registering or updating 3 implicit client-side tools (play_exercise_video, control_exercise_video, analyze_patient_pose)...'
  );

  const toolDefinitions = [
    {
      flow: 'implicit',
      data: {
        name: 'play_exercise_video',
        description:
          'Launches or seeks the synchronized Multi-Pane Exercise Studio (Reference Video + 2D Biomechanical Stick Figure + Live Webcam Mirror). Call this after triage or whenever the user asks to start or jump to an exercise.',
        parameters: {
          type: 'object',
          properties: {
            exerciseId: {
              type: 'string',
              enum: ['bird_dog', 'cat_cow', 'wall_angels'],
              description: 'The identifier of the corrective exercise video to play.',
            },
            patientFocusNote: {
              type: 'string',
              description:
                'A personalized 1-sentence form cue explaining what the patient should focus on based on their MediaPipe pose metrics and triage answers.',
            },
            timestampSeconds: {
              type: 'number',
              description:
                'Optional timestamp in seconds (e.g. 2.0, 4.0, 6.0, or 8.0) to seek the exercise studio directly to.',
            },
          },
          required: ['exerciseId', 'patientFocusNote'],
        },
      },
    },
    {
      flow: 'implicit',
      data: {
        name: 'control_exercise_video',
        description:
          'Controls step-by-step stage progression, playback, speed, and composite reference mode (YouTube PT Reference + Live Webcam + Stick Figure, or Real Human Studio Reference + Live Webcam + Stick Figure) in response to user speech.',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: [
                'pause',
                'play',
                'seek',
                'slow_motion',
                'normal_speed',
                'side_by_side',
                'youtube_demo',
                'mirror_webcam',
                'next_stage',
                'prev_stage',
              ],
              description:
                'Action to perform: use "youtube_demo" when the user asks for the YouTube reference video alongside their live camera and stick figure; use "next_stage" when they master the current form stage.',
            },
            timestampSeconds: {
              type: 'number',
              description:
                'Optional timestamp in seconds (e.g., 2.0, 4.0, 6.0, 8.0) when action is "seek" or "pause".',
            },
            reason: {
              type: 'string',
              description: 'Short coaching reason shown to the user in the studio.',
            },
          },
          required: ['action'],
        },
      },
    },
    {
      flow: 'implicit',
      data: {
        name: 'analyze_patient_pose',
        description:
          'Triggers a live MediaPipe PoseLandmarker posture reading in the browser and returns current trunk lean, shoulder elevation, and knee valgus angles so Maya can give real-time biomechanical feedback.',
        parameters: {
          type: 'object',
          properties: {
            focusArea: {
              type: 'string',
              enum: ['spine', 'shoulder', 'knee', 'full_body'],
              description: 'Which anatomical region to focus the live posture check on.',
            },
            requestNote: {
              type: 'string',
              description: 'Short note explaining what Maya is checking for the patient.',
            },
          },
          required: ['focusArea'],
        },
      },
    },
  ];

  let existingFunctions = [];
  const listFnRes = await fetch(`${NAPSTER_BASE_URL}/functions`, { headers });
  if (listFnRes.ok) {
    const fnList = await listFnRes.json();
    existingFunctions = fnList?.items || [];
  }

  const registeredFunctionIds = [];
  const registeredFunctionsData = [];

  for (const fnPayload of toolDefinitions) {
    const fnName = fnPayload.data.name;
    const existingFn = existingFunctions.find(
      (fn) => fn.id === fnName || fn.data?.name === fnName
    );
    let fnId = fnName;
    let fnData = null;

    if (existingFn) {
      fnId = existingFn.id;
      const updateFnRes = await fetch(
        `${NAPSTER_BASE_URL}/functions/${encodeURIComponent(fnId)}`,
        {
          method: 'PUT',
          headers,
          body: JSON.stringify(fnPayload),
        }
      );
      if (updateFnRes.ok) {
        fnData = await updateFnRes.json();
        console.log(`   -> Updated implicit function "${fnName}" (ID: ${fnId})`);
      } else {
        fnData = existingFn;
        console.log(`   -> Implicit function "${fnName}" already registered (ID: ${fnId})`);
      }
    } else {
      const createFnRes = await fetch(`${NAPSTER_BASE_URL}/functions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(fnPayload),
      });
      if (!createFnRes.ok) {
        const errText = await createFnRes.text();
        throw new Error(
          `Failed to register implicit function "${fnName}" (${createFnRes.status}): ${errText}`
        );
      }
      fnData = await createFnRes.json();
      fnId = fnData.id || fnData.functionId || fnName;
      console.log(`   -> Registered new implicit function "${fnName}" (ID: ${fnId})`);
    }

    registeredFunctionIds.push(fnId);
    registeredFunctionsData.push(fnData);
  }

  const functionId = registeredFunctionIds.join(', ');
  const functionData = registeredFunctionsData;

  console.log(
    '3/3 Configuring Omniagent with v2 companion, native Web Search, expressive providerSettings, and 3 implicit tools...'
  );
  const agentPayload = {
    name: 'Maya Lin - AI Physiotherapy & Mobility Coach',
    companionId,
    voiceId: 'shimmer',
    functions: registeredFunctionIds,
    useWebSearch: true,
    disableIdleTimeout: true,
    providerSettings: {
      instructions: MAYA_SYSTEM_INSTRUCTIONS,
      temperature: 0.75,
      turnDetection: {
        threshold: 0.6,
        prefix_padding_ms: 300,
        silence_duration_ms: 500,
      },
      noiseReduction: {
        type: 'nearField',
      },
    },
  };

  let agentData = null;
  let agentId = process.env.NAPSTER_AGENT_ID;

  // If NAPSTER_AGENT_ID already exists in backend/.env, PATCH it in-place first
  if (agentId && agentId !== 'your_napster_agent_id_here') {
    const patchRes = await fetch(`${NAPSTER_BASE_URL}/agents/${encodeURIComponent(agentId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(agentPayload),
    });
    if (patchRes.ok) {
      agentData = await patchRes.json();
      agentId = agentData.id || agentId;
      console.log(`   -> Updated existing Omniagent in-place (ID: ${agentId})`);
    } else {
      console.warn(
        `   -> Could not PATCH existing agent ${agentId} (${patchRes.status}), creating fresh Omniagent...`
      );
      agentId = null;
    }
  }

  if (!agentData) {
    const agentRes = await fetch(`${NAPSTER_BASE_URL}/agents`, {
      method: 'POST',
      headers,
      body: JSON.stringify(agentPayload),
    });

    if (!agentRes.ok) {
      const errText = await agentRes.text();
      throw new Error(`Failed to create Omniagent (${agentRes.status}): ${errText}`);
    }
    agentData = await agentRes.json();
    agentId = agentData.id || agentData.agentId;
  }

  // Bind WebRTC channel configuration (videoPolicy: "required")
  try {
    const webrtcRes = await fetch(
      `${NAPSTER_BASE_URL}/agents/${encodeURIComponent(agentId)}/channels/webrtc`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({ videoPolicy: 'required' }),
      }
    );
    if (webrtcRes.ok) {
      console.log('   -> Bound WebRTC channel configuration (videoPolicy: "required")');
    }
  } catch (err) {
    console.warn('   -> WebRTC channel config notice:', err.message);
  }

  persistAgentIdToEnv(agentId);

  console.log('\n============================================================');
  console.log('Napster Omniagent Provisioned Successfully!');
  console.log(`Companion ID : ${companionId} (v2 Natural Facial Expressions)`);
  console.log(`Function ID  : ${functionId}`);
  console.log(`Agent ID     : ${agentId}`);
  console.log('============================================================');

  return {
    companionId,
    functionId,
    agentId,
    companionData,
    functionData,
    agentData,
  };
}

// Allow direct CLI invocation via `npm run setup-agent`
const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  provisionNapsterOmniagent().catch((err) => {
    console.error('\n[setup-agent Error]:', err.message);
    process.exit(1);
  });
}
