import { configureStore, createSlice } from '@reduxjs/toolkit';

// Napster API strict requirement: letters, numbers, underscores, and hyphens only, max 32 chars
export const EXTERNAL_CLIENT_ID_REGEX = /^[A-Za-z0-9_-]{1,32}$/;

export function sanitizeExternalClientId(raw) {
  const cleaned = String(raw || '')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .slice(0, 32);
  return cleaned.length > 0 ? cleaned : 'patient-maya-ignite-2026';
}

const initialState = {
  stage: 'pose_analysis', // 'pose_analysis' | 'consultation'
  userId: 'patient-maya-ignite-2026',
  sessionNumber: 1,
  isFollowUpSession: false,
  selectedPreset: 'lumbar_flexion_compensation',
  conditionKey: 'lumbar_flexion_compensation',
  measuredMetrics: {
    trunkLeanAngle: 72.4,
    wristToShoulderElevation: 118.0,
    elevationAsymmetry: 5.2,
    kneeValgusAngle: 4.1,
    confidenceScore: 96,
    framesAnalyzed: 48,
  },
  activeCondition: null,
  connectionPayload: null,
  triageStep: 1, // 1, 2, 3, or 4 (completed)
  redFlagTriggered: false,
  activeExercise: null, // { exerciseId, name, videoUrl, patientFocusNote, cues }
  triggeredCues: [], // Array of { timestamp, visual_cue, commandSent }
  commandLog: [], // Live log of Napster WebRTC DataChannel events & sendCommand payloads
};

const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    setStage(state, action) {
      state.stage = action.payload;
    },
    setUserId(state, action) {
      // Strip disallowed characters and clamp to 32 chars to enforce ^[A-Za-z0-9_-]{1,32}$
      state.userId = String(action.payload || '')
        .replace(/[^A-Za-z0-9_-]/g, '')
        .slice(0, 32);
    },
    setPoseAnalysisResult(state, action) {
      const { conditionKey, measuredMetrics, selectedPreset } = action.payload;
      state.conditionKey = conditionKey;
      state.measuredMetrics = measuredMetrics;
      if (selectedPreset) {
        state.selectedPreset = selectedPreset;
      }
    },
    startConsultationSession(state, action) {
      const { condition, conditionKey, connectionPayload, isFollowUp } = action.payload;
      state.activeCondition = condition;
      state.conditionKey = conditionKey;
      state.connectionPayload = connectionPayload;
      state.isFollowUpSession = Boolean(isFollowUp);
      state.stage = 'consultation';
      state.triageStep = isFollowUp ? 4 : 1;
      state.redFlagTriggered = false;
      state.activeExercise = null;
      state.triggeredCues = [];
      if (isFollowUp) {
        state.sessionNumber += 1;
      }
    },
    advanceTriageStep(state) {
      if (state.triageStep < 4 && !state.redFlagTriggered) {
        state.triageStep += 1;
      }
    },
    triggerRedFlagStop(state) {
      state.redFlagTriggered = true;
      state.activeExercise = null;
    },
    setActiveExercise(state, action) {
      state.activeExercise = action.payload;
      state.triageStep = 4;
      state.triggeredCues = [];
    },
    recordTriggeredCue(state, action) {
      state.triggeredCues.push(action.payload);
    },
    resetTriggeredCues(state) {
      state.triggeredCues = [];
    },
    appendCommandLog(state, action) {
      state.commandLog.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: new Date().toLocaleTimeString(),
        ...action.payload,
      });
    },
  },
});

export const {
  setStage,
  setUserId,
  setPoseAnalysisResult,
  startConsultationSession,
  advanceTriageStep,
  triggerRedFlagStop,
  setActiveExercise,
  recordTriggeredCue,
  resetTriggeredCues,
  appendCommandLog,
} = sessionSlice.actions;

export const store = configureStore({
  reducer: {
    session: sessionSlice.reducer,
  },
});
