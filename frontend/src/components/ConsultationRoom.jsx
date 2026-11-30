import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import * as NapsterSdkModule from '@touchcastllc/napster-companion-api';
import '@touchcastllc/napster-companion-api/styles';
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  MessageCircle,
  Play,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  advanceTriageStep,
  appendCommandLog,
  recordTriggeredCue,
  resetTriggeredCues,
  setActiveExercise,
  triggerRedFlagStop,
} from '../store';
import ExerciseSplitStudio from './ExerciseSplitStudio';

const NapsterCompanionApiSdk =
  NapsterSdkModule.NapsterCompanionApiSdk ||
  NapsterSdkModule.default?.NapsterCompanionApiSdk ||
  NapsterSdkModule.default;

const DataChannelMessageType = NapsterSdkModule.DataChannelMessageType ||
  NapsterSdkModule.default?.DataChannelMessageType || {
    FUNCTION_CALL_OUTPUT: 'FUNCTION_CALL_OUTPUT',
    SEND_MESSAGE: 'SEND_MESSAGE',
  };

const TRIAGE_STEP_LABELS = [
  '1. Sensation Check',
  '2. Daily Pattern',
  '3. Safety Screen',
];

export default function ConsultationRoom({
  getToken,
  demoFallback,
  onBackToAnalyzer,
  onStartFollowUpSession,
  isReconnecting,
}) {
  const dispatch = useDispatch();
  const {
    userId,
    sessionNumber,
    isFollowUpSession,
    measuredMetrics,
    conditionKey,
    activeCondition,
    connectionPayload,
    triageStep,
    redFlagTriggered,
    activeExercise,
    triggeredCues,
  } = useSelector((state) => state.session);

  const sdkContainerRef = useRef(null);
  const sdkInstanceRef = useRef(null);
  const exerciseVideoRef = useRef(null);
  const humanVideoRef = useRef(null);
  const triggeredTimestampsRef = useRef(new Set());
  const avatarReadyRef = useRef(false);
  const getTokenRef = useRef(getToken);
  const launchExerciseVideoRef = useRef(null);
  const controlExerciseVideoRef = useRef(null);
  const analyzePatientPoseRef = useRef(null);
  const liveMirrorMetricsRef = useRef(null);
  const liveCameraPersonDetectedRef = useRef(false);

  const [sdkStatus, setSdkStatus] = useState('initializing'); // 'initializing' | 'connected' | 'simulator'
  const [isAvatarSpeaking, setIsAvatarSpeaking] = useState(false);
  const [avatarMoodState, setAvatarMoodState] = useState('coaching'); // 'coaching' | 'empathy_alert' | 'celebrating'
  const [selectedTimestamp, setSelectedTimestamp] = useState(null);
  const [studioViewMode, setStudioViewMode] = useState('side_by_side'); // 'side_by_side' | 'youtube_demo' | 'mirror_webcam'
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [latestToolToast, setLatestToolToast] = useState('');

  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const condition = activeCondition || {
    label: 'Lower Back / Lumbar Overload (Forward Bend Compensation)',
    biomechanical_summary:
      'Limited hip hinge with excessive lumbar spinal rounding during forward flexion.',
    follow_up_script: [
      'Does that pull feel more like a tight band across your lower back, or deep stiffness in the backs of your thighs?',
      'When you wake up in the morning or stand up after sitting, does that stiffness take several minutes to loosen?',
      'Before we try a gentle movement—for your safety—are you experiencing any numbness, tingling, radiating leg pain, or acute trauma?',
    ],
    recommended_exercises: ['cat_cow', 'bird_dog'],
  };

  /**
   * Sends a DataChannel command to the live Napster WebRTC avatar instance
   * using `instance.sendCommand({ type, data })` and logs it to the Judge Inspector.
   */
  const sendNapsterCommand = useCallback(
    (commandObj, summaryNote) => {
      if (sdkInstanceRef.current && typeof sdkInstanceRef.current.sendCommand === 'function') {
        try {
          sdkInstanceRef.current.sendCommand(commandObj);
        } catch (err) {
          console.warn('[Napster sendCommand warning]:', err);
        }
      }
      dispatch(
        appendCommandLog({
          type: commandObj.type,
          payload: commandObj.data,
          summary: summaryNote,
        })
      );
    },
    [dispatch]
  );

  /**
   * Loads `<exerciseId>_cues.json`, sets both the Real-Life Human & 2D Stick Figure sources
   * (plus YouTube PT demo ID), displays `patientFocusNote`, and starts playback in lockstep.
   */
  const launchExerciseVideo = useCallback(
    async (rawExerciseId, rawPatientFocusNote, rawTimestampSeconds = null) => {
      const exerciseId =
        rawExerciseId || condition.recommended_exercises?.[0] || 'cat_cow';
      const patientFocusNote =
        rawPatientFocusNote ||
        `Focus on slow, pain-free segmental control to offload your ${condition.label}.`;
      const targetTimestamp =
        typeof rawTimestampSeconds === 'number' && !Number.isNaN(rawTimestampSeconds)
          ? rawTimestampSeconds
          : null;

      const res = await fetch(`/cues/${exerciseId}_cues.json`);
      const cueData = await res.json();

      triggeredTimestampsRef.current = new Set();
      dispatch(resetTriggeredCues());

      if (targetTimestamp !== null) {
        for (const c of cueData.cues || []) {
          if (c.timestamp <= targetTimestamp) {
            triggeredTimestampsRef.current.add(c.timestamp);
          }
        }
        setSelectedTimestamp(targetTimestamp);
      } else {
        setSelectedTimestamp(cueData.cues?.[0]?.timestamp || 2.0);
      }

      dispatch(
        setActiveExercise({
          exerciseId: cueData.exerciseId || exerciseId,
          name: cueData.name || exerciseId,
          videoUrl: cueData.videoUrl || `/videos/${exerciseId}.mp4`,
          humanVideoUrl: cueData.humanVideoUrl || `/videos/human/${exerciseId}_human.mp4`,
          youtubeVideoId: cueData.youtubeVideoId || null,
          youtubeTitle: cueData.youtubeTitle || cueData.name || exerciseId,
          patientFocusNote,
          cues: cueData.cues || [],
        })
      );

      setIsPlaying(true);
      setAvatarMoodState('coaching');

      setTimeout(() => {
        const startSec = targetTimestamp !== null ? targetTimestamp : 0;
        if (exerciseVideoRef.current) {
          exerciseVideoRef.current.currentTime = startSec;
          exerciseVideoRef.current.playbackRate = playbackRate;
          exerciseVideoRef.current.play().catch(() => {});
        }
        if (humanVideoRef.current) {
          humanVideoRef.current.currentTime = startSec;
          humanVideoRef.current.playbackRate = playbackRate;
          humanVideoRef.current.play().catch(() => {});
        }
      }, 150);

      return cueData;
    },
    [condition, dispatch, playbackRate]
  );

  /**
   * Executes Maya's implicit `control_exercise_video` tool on both synchronized players
   * (pause, play, seek, 0.5x slow_motion, normal_speed, next_stage, prev_stage, or reference switching).
   */
  const executeControlExerciseVideo = useCallback(
    (action, timestampSeconds = null, reason = '') => {
      const primary = exerciseVideoRef.current;
      const human = humanVideoRef.current;
      const cues = activeExercise?.cues || [];
      let nextRate = playbackRate;
      let nextMode = studioViewMode;

      if (typeof timestampSeconds === 'number' && !Number.isNaN(timestampSeconds)) {
        if (primary) primary.currentTime = timestampSeconds;
        if (human) human.currentTime = timestampSeconds;
        setSelectedTimestamp(timestampSeconds);
      }

      if (action === 'pause') {
        if (primary) primary.pause();
        if (human) human.pause();
        setIsPlaying(false);
      } else if (action === 'play') {
        if (primary) primary.play().catch(() => {});
        if (human) human.play().catch(() => {});
        setIsPlaying(true);
      } else if (action === 'seek') {
        if (primary) primary.pause();
        if (human) human.pause();
        setIsPlaying(false);
      } else if (action === 'slow_motion') {
        nextRate = 0.5;
        setPlaybackRate(0.5);
        if (primary) primary.playbackRate = 0.5;
        if (human) human.playbackRate = 0.5;
      } else if (action === 'normal_speed') {
        nextRate = 1.0;
        setPlaybackRate(1.0);
        if (primary) primary.playbackRate = 1.0;
        if (human) human.playbackRate = 1.0;
      } else if (
        action === 'side_by_side' ||
        action === 'youtube_demo' ||
        action === 'mirror_webcam'
      ) {
        nextMode = action;
        setStudioViewMode(action);
      } else if (action === 'next_stage' && cues.length > 0) {
        const currSec = selectedTimestamp || primary?.currentTime || 2.0;
        const currIdx = cues.findIndex((c) => Math.abs(c.timestamp - currSec) < 0.8);
        const nextIdx = Math.min(cues.length - 1, (currIdx === -1 ? 0 : currIdx) + 1);
        const nextTs = cues[nextIdx].timestamp;
        if (primary) primary.currentTime = nextTs;
        if (human) human.currentTime = nextTs;
        setSelectedTimestamp(nextTs);
      } else if (action === 'prev_stage' && cues.length > 0) {
        const currSec = selectedTimestamp || primary?.currentTime || 2.0;
        const currIdx = cues.findIndex((c) => Math.abs(c.timestamp - currSec) < 0.8);
        const prevIdx = Math.max(0, (currIdx === -1 ? 0 : currIdx) - 1);
        const prevTs = cues[prevIdx].timestamp;
        if (primary) primary.currentTime = prevTs;
        if (human) human.currentTime = prevTs;
        setSelectedTimestamp(prevTs);
      }

      const currentSec = Number(
        (primary?.currentTime || timestampSeconds || selectedTimestamp || 0).toFixed(1)
      );
      const nearestCue = cues.reduce((best, cue) => {
        if (!best) return cue;
        return Math.abs(cue.timestamp - currentSec) < Math.abs(best.timestamp - currentSec)
          ? cue
          : best;
      }, null);

      setLatestToolToast(
        `Maya ran control_exercise_video("${action}"${
          timestampSeconds !== null ? `, ${timestampSeconds}s` : ''
        })${reason ? ` — ${reason}` : ''}`
      );

      return {
        status: 'ok',
        action,
        currentTimeSeconds: currentSec,
        playbackRate: nextRate,
        studioViewMode: nextMode,
        nearestCue,
      };
    },
    [activeExercise, playbackRate, selectedTimestamp, studioViewMode]
  );

  /**
   * Executes Maya's implicit `analyze_patient_pose` tool — strictly grounded in live laptop camera detection!
   * If no person is currently detected in the laptop webcam stream, returns `liveCameraDetected: false`
   * so Maya never hallucinates or guesses about the user's posture before seeing them.
   */
  const executeAnalyzePatientPose = useCallback(
    (focusArea = 'full_body', requestNote = '') => {
      if (!liveCameraPersonDetectedRef.current || !liveMirrorMetricsRef.current) {
        setLatestToolToast(
          `Maya ran analyze_patient_pose("${focusArea}") -> Waiting for your body in the laptop camera frame`
        );
        return {
          status: 'no_person_detected_in_laptop_camera',
          liveCameraDetected: false,
          focusArea,
          requestNote,
          message:
            'The laptop camera does not currently see the user in frame. Ask the user to enable their laptop camera and step back slightly so their upper body and arms are visible.',
        };
      }

      const activeMetrics = liveMirrorMetricsRef.current;
      setLatestToolToast(
        `Maya ran analyze_patient_pose("${focusArea}") [Live Laptop Cam] -> Trunk ${activeMetrics.trunkLeanAngle}°, Reach ${activeMetrics.wristToShoulderElevation}°, Knee ${activeMetrics.kneeValgusAngle}°`
      );

      return {
        status: 'analyzed',
        liveCameraDetected: true,
        source: 'live_laptop_camera_mediapipe',
        focusArea,
        requestNote,
        conditionLabel: condition.label,
        measuredMetrics: activeMetrics,
      };
    },
    [condition.label]
  );

  // Auto-load the condition's primary exercise studio immediately on mount so all panes (Laptop Cam, YouTube PT, 2D Stick Figure, Human Demo) are visible from second zero
  useEffect(() => {
    if (!activeExercise) {
      const defaultEx = condition.recommended_exercises?.[0] || 'cat_cow';
      launchExerciseVideo(
        defaultEx,
        `Step into your laptop camera view so Maya can watch your real posture and guide your ${condition.label} step-by-step.`
      ).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    launchExerciseVideoRef.current = launchExerciseVideo;
  }, [launchExerciseVideo]);

  useEffect(() => {
    controlExerciseVideoRef.current = executeControlExerciseVideo;
  }, [executeControlExerciseVideo]);

  useEffect(() => {
    analyzePatientPoseRef.current = executeAnalyzePatientPose;
  }, [executeAnalyzePatientPose]);

  /**
   * Handles the implicit client-side tool call `play_exercise_video`
   * arriving via `onData` with `message.event === "function_implicitly_called"` and snake_case `call_id`.
   */
  const handleImplicitExerciseTool = useCallback(
    async (
      exerciseId,
      patientFocusNote,
      call_id = `call_${Date.now()}`,
      timestampSeconds = null
    ) => {
      try {
        const cueData = await launchExerciseVideo(
          exerciseId,
          patientFocusNote,
          timestampSeconds
        );

        sendNapsterCommand(
          {
            type: DataChannelMessageType.FUNCTION_CALL_OUTPUT,
            data: {
              call_id,
              output: {
                status: 'playing',
                exerciseId: cueData?.exerciseId || exerciseId,
                jumpedToTimestamp: timestampSeconds ?? 0,
                cues: cueData?.cues || [],
              },
              delay: false,
            },
          },
          `onData ("function_implicitly_called") -> play_exercise_video("${exerciseId}", timestamp=${
            timestampSeconds ?? 0
          }s) acknowledged with call_id="${call_id}"`
        );
      } catch (err) {
        console.error('Failed to launch exercise video or send FUNCTION_CALL_OUTPUT:', err);
      }
    },
    [launchExerciseVideo, sendNapsterCommand]
  );

  /**
   * Mount Napster Companion Web SDK (`NapsterCompanionApiSdk.init(tokenFetcher, options)`)
   * once per ConsultationRoom mount (`key={sessionMountKey}` in App.jsx).
   * Using refs for `getToken` and tool handlers prevents Redux state updates
   * inside `getToken()` from triggering a `useEffect` cleanup (`instance.destroy()`).
   */
  useEffect(() => {
    let mounted = true;

    async function mountNapsterSdk() {
      if (!sdkContainerRef.current) return;

      try {
        setSdkStatus('initializing');
        avatarReadyRef.current = false;

        if (sdkInstanceRef.current && typeof sdkInstanceRef.current.destroy === 'function') {
          sdkInstanceRef.current.destroy();
          sdkInstanceRef.current = null;
        }

        const tokenFetcher = async () => {
          const token = await getTokenRef.current(isFollowUpSession);
          if (!token) {
            throw new Error(
              'No live Napster token returned (configure NAPSTER_API_KEY & NAPSTER_AGENT_ID in backend/.env).'
            );
          }
          return token;
        };

        if (NapsterCompanionApiSdk && typeof NapsterCompanionApiSdk.init === 'function') {
          let instance = null;
          instance = await NapsterCompanionApiSdk.init(tokenFetcher, {
            layout: {
              type: 'inline',
              mountContainer: sdkContainerRef.current,
            },
            style: {
              view: 'rectangle',
              accentColor: '#0d9488',
            },
            features: {
              inactiveTimeout: { enabled: false },
              screenShare: { enabled: true },
              disclaimer: {
                enabled: true,
                text: 'AI mobility guide — not a substitute for professional medical diagnosis.',
              },
            },
            onAvatarReady: (isReady) => {
              avatarReadyRef.current = Boolean(isReady);
              if (mounted && isReady) {
                setSdkStatus('connected');
              }
            },
            onData: async (message) => {
              if (!message) return;

              // Track live avatar talk state so the UI displays when Maya is actively speaking
              if (message.event === 'talk_state_changed') {
                if (mounted) {
                  setIsAvatarSpeaking(message.data?.state === 'started');
                }
                return;
              }

              // React immediately to user speech transcripts (e.g. "YouTube reference", "human demo", or vocal pain sounds)
              const rawText =
                message.data?.transcript ||
                message.data?.text ||
                message.data?.content ||
                '';
              const isUserTranscript =
                message.data?.role === 'user' ||
                message.event?.includes('input_audio_transcription') ||
                message.event === 'user_transcript';

              if (mounted && isUserTranscript && rawText) {
                const lower = rawText.toLowerCase();
                if (lower.includes('youtube')) {
                  controlExerciseVideoRef.current?.(
                    'youtube_demo',
                    null,
                    'Switched to YouTube PT reference from voice request'
                  );
                } else if (lower.includes('human') || lower.includes('studio demo')) {
                  controlExerciseVideoRef.current?.(
                    'side_by_side',
                    null,
                    'Switched to Studio Human reference from voice request'
                  );
                } else if (
                  /\b(ow+|ouch|ugh+|aah+|argh+|hurts?|pinch|pinching|sharp pain)\b/i.test(rawText)
                ) {
                  setAvatarMoodState('empathy_alert');
                  controlExerciseVideoRef.current?.(
                    'pause',
                    null,
                    `Paused automatically on vocal pain sound ("${rawText}")`
                  );
                }
              }

              if (message.event !== 'function_implicitly_called') return;

              const { call_id, name, arguments: args } = message.data || {};
              const parsedArgs =
                typeof args === 'string' ? JSON.parse(args || '{}') : args || {};
              const activeInstance = instance || sdkInstanceRef.current;

              // Tool 1: play_exercise_video
              if (name === 'play_exercise_video') {
                const { exerciseId, patientFocusNote, timestampSeconds } = parsedArgs;
                const cueData = launchExerciseVideoRef.current
                  ? await launchExerciseVideoRef.current(
                      exerciseId,
                      patientFocusNote,
                      timestampSeconds
                    )
                  : null;

                const commandPayload = {
                  type: DataChannelMessageType.FUNCTION_CALL_OUTPUT,
                  data: {
                    call_id,
                    output: {
                      status: 'playing',
                      exerciseId: cueData?.exerciseId || exerciseId,
                      jumpedToTimestamp: timestampSeconds ?? 0,
                      cues: cueData?.cues || [],
                    },
                    delay: false,
                  },
                };

                if (activeInstance && typeof activeInstance.sendCommand === 'function') {
                  activeInstance.sendCommand(commandPayload);
                }
                dispatch(
                  appendCommandLog({
                    type: commandPayload.type,
                    payload: commandPayload.data,
                    summary: `onData("play_exercise_video") -> FUNCTION_CALL_OUTPUT sent (timestamp=${
                      timestampSeconds ?? 0
                    }s)`,
                  })
                );
                return;
              }

              // Tool 2: control_exercise_video (pause, play, seek, slow_motion, view modes)
              if (name === 'control_exercise_video') {
                const { action, timestampSeconds, reason } = parsedArgs;
                const result = controlExerciseVideoRef.current
                  ? controlExerciseVideoRef.current(action, timestampSeconds, reason)
                  : { status: 'ok', action };

                const commandPayload = {
                  type: DataChannelMessageType.FUNCTION_CALL_OUTPUT,
                  data: {
                    call_id,
                    output: result,
                    delay: false,
                  },
                };

                if (activeInstance && typeof activeInstance.sendCommand === 'function') {
                  activeInstance.sendCommand(commandPayload);
                }
                dispatch(
                  appendCommandLog({
                    type: commandPayload.type,
                    payload: commandPayload.data,
                    summary: `onData("control_exercise_video") -> action="${action}" acknowledged`,
                  })
                );
                return;
              }

              // Tool 3: analyze_patient_pose (live MediaPipe posture reading)
              if (name === 'analyze_patient_pose') {
                const { focusArea, requestNote } = parsedArgs;
                const result = analyzePatientPoseRef.current
                  ? analyzePatientPoseRef.current(focusArea, requestNote)
                  : { status: 'analyzed', focusArea };

                const commandPayload = {
                  type: DataChannelMessageType.FUNCTION_CALL_OUTPUT,
                  data: {
                    call_id,
                    output: result,
                    delay: false,
                  },
                };

                if (activeInstance && typeof activeInstance.sendCommand === 'function') {
                  activeInstance.sendCommand(commandPayload);
                }
                dispatch(
                  appendCommandLog({
                    type: commandPayload.type,
                    payload: commandPayload.data,
                    summary: `onData("analyze_patient_pose") -> focusArea="${focusArea}" metrics returned to Maya`,
                  })
                );
              }
            },
          });

          if (mounted) {
            sdkInstanceRef.current = instance;
            setSdkStatus('connected');
            dispatch(
              appendCommandLog({
                type: 'SDK_INIT',
                payload: {
                  externalClientId: userId,
                  layout: 'inline',
                  inactiveTimeout: false,
                  screenShare: true,
                },
                summary: `NapsterCompanionApiSdk.init(tokenFetcher, { layout: inline, onAvatarReady, onData, features }) active for externalClientId="${userId}"`,
              })
            );
          }
        } else {
          await getTokenRef.current(isFollowUpSession);
          if (mounted) setSdkStatus('simulator');
        }
      } catch (err) {
        console.warn('[NapsterCompanionApiSdk.init Notice]:', err.message);
        if (mounted) {
          setSdkStatus('simulator');
        }
      }
    }

    mountNapsterSdk();

    return () => {
      mounted = false;
      avatarReadyRef.current = false;
      if (sdkInstanceRef.current && typeof sdkInstanceRef.current.destroy === 'function') {
        try {
          sdkInstanceRef.current.destroy();
        } catch (_e) {
          // ignore cleanup error
        }
        sdkInstanceRef.current = null;
      }
    };
    // Intentionally run once per ConsultationRoom mount (App.jsx keys ConsultationRoom by sessionMountKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * HTML5 <video> ontimeupdate handler:
   * Tracks triggered VLM timestamps in a Set and injects `[VIDEO_TIMESTAMP ...]` cues
   * using `role: 'system'`, `trigger_response: true`, and `delay: true` so consecutive 2s
   * checkpoints queue smoothly instead of interrupting Maya mid-sentence.
   */
  const handleVideoTimeUpdate = () => {
    const videoEl = exerciseVideoRef.current;
    if (!videoEl || !activeExercise?.cues) return;

    const currentTime = videoEl.currentTime;

    for (const cue of activeExercise.cues) {
      if (
        currentTime >= cue.timestamp &&
        !triggeredTimestampsRef.current.has(cue.timestamp)
      ) {
        triggeredTimestampsRef.current.add(cue.timestamp);
        setSelectedTimestamp(cue.timestamp);

        const messageText = `[VIDEO_TIMESTAMP ${cue.timestamp}s] The exercise video is now at the ${cue.timestamp}s checkpoint showing: "${cue.visual_cue}". Give one brief, expressive coaching sentence (10-15 words) connecting this exact position to my ${condition.label}.`;

        sendNapsterCommand(
          {
            type: DataChannelMessageType.SEND_MESSAGE,
            data: {
              text: messageText,
              role: 'system',
              trigger_response: true,
              delay: true,
            },
          },
          `Injected VLM cue @ ${cue.timestamp}s (role="system", delay=true) into live WebRTC session`
        );

        dispatch(
          recordTriggeredCue({
            timestamp: cue.timestamp,
            visual_cue: cue.visual_cue,
            injectedPrompt: messageText,
            avatarCoachingReply: `Coached live @ ${cue.timestamp}s`,
          })
        );
      }
    }
  };

  /**
   * Interactive Timestamp Checkpoint Click Handler:
   * Lets the user click any stage card (2.0s, 4.0s, 6.0s, 8.0s) to seek and pause both videos
   * on that exact frame and immediately ask Maya for specific form help at that stage.
   */
  const handleInspectTimestampCue = (cue) => {
    if (!cue) return;
    setSelectedTimestamp(cue.timestamp);
    setIsPlaying(false);
    setAvatarMoodState('coaching');
    triggeredTimestampsRef.current.add(cue.timestamp);

    if (exerciseVideoRef.current) {
      exerciseVideoRef.current.currentTime = cue.timestamp;
      exerciseVideoRef.current.pause();
    }
    if (humanVideoRef.current) {
      humanVideoRef.current.currentTime = cue.timestamp;
      humanVideoRef.current.pause();
    }

    if (
      sdkInstanceRef.current &&
      typeof sdkInstanceRef.current.stopAvatarTalking === 'function'
    ) {
      try {
        sdkInstanceRef.current.stopAvatarTalking();
      } catch (_e) {
        // ignore
      }
    }

    const questionText = `[VIDEO_TIMESTAMP ${cue.timestamp}s] I paused the ${
      activeExercise?.name || 'exercise'
    } video at the ${cue.timestamp.toFixed(1)}s stage ("${
      cue.visual_cue
    }"). Can you coach me step-by-step on how to match the stick figure at this ${cue.timestamp.toFixed(
      1
    )}s checkpoint for my ${condition.label}?`;

    sendNapsterCommand(
      {
        type: DataChannelMessageType.SEND_MESSAGE,
        data: {
          text: questionText,
          role: 'user',
          trigger_response: true,
          delay: false,
        },
      },
      `User selected ${cue.timestamp.toFixed(1)}s stage -> requested step-by-step coaching`
    );

    dispatch(
      recordTriggeredCue({
        timestamp: cue.timestamp,
        visual_cue: cue.visual_cue,
        injectedPrompt: questionText,
        avatarCoachingReply: `Inspecting Stage @ ${cue.timestamp}s`,
      })
    );
  };

  /**
   * Real-time Visual Posture Reflex Handler:
   * Triggered when the user raises their arm above 90° and suddenly drops it on webcam.
   */
  const handleSuddenPostureDrop = useCallback(
    ({ peakAngle, currentAngle }) => {
      executeControlExerciseVideo(
        'pause',
        null,
        `Paused automatically: sudden arm drop (${peakAngle}° → ${currentAngle}°)`
      );
      setAvatarMoodState('empathy_alert');

      if (
        sdkInstanceRef.current &&
        typeof sdkInstanceRef.current.stopAvatarTalking === 'function'
      ) {
        try {
          sdkInstanceRef.current.stopAvatarTalking();
        } catch (_e) {
          // ignore
        }
      }

      sendNapsterCommand(
        {
          type: DataChannelMessageType.SEND_MESSAGE,
          data: {
            text: `[POSE_EVENT: SUDDEN_ARM_DROP] The user just raised their arm to ${peakAngle}° (above 90°) and suddenly dropped it down to ${currentAngle}° in under a second! Pause the exercise immediately, soften your voice with warm empathy, and ask gently if raising their arm past 90 degrees pinched or hurt. (Remember: if they say yes, compassionately tell them to avoid that position immediately.)`,
            role: 'system',
            trigger_response: true,
            delay: false,
          },
        },
        `Sudden posture drop detected (${peakAngle}° -> ${currentAngle}°) -> triggered empathetic pain check`
      );
    },
    [executeControlExerciseVideo, sendNapsterCommand]
  );

  /**
   * Real-time Vocal Pain Sound / Wince Handler:
   * Triggered when the user makes a painful vocalization ("Ow!", "Ouch!", "Ugh", "That hurts") during a movement.
   */
  const handleVocalPainDetected = useCallback(
    (detectedSound) => {
      executeControlExerciseVideo(
        'pause',
        null,
        `Paused automatically: vocal pain sound ("${detectedSound}")`
      );
      setAvatarMoodState('empathy_alert');

      if (
        sdkInstanceRef.current &&
        typeof sdkInstanceRef.current.stopAvatarTalking === 'function'
      ) {
        try {
          sdkInstanceRef.current.stopAvatarTalking();
        } catch (_e) {
          // ignore
        }
      }

      sendNapsterCommand(
        {
          type: DataChannelMessageType.SEND_MESSAGE,
          data: {
            text: `[AUDIO_EVENT: VOCAL_PAIN_SOUND] The user just made a painful sound or wince ("${detectedSound}") while doing the movement! Stop coaching the current step immediately, speak with deep warmth and concern, and ask if that movement just hurt or pinched. If they say yes, compassionately tell them to avoid that position right away.`,
            role: 'system',
            trigger_response: true,
            delay: false,
          },
        },
        `Vocal pain sound detected ("${detectedSound}") -> triggered immediate empathetic check-in`
      );
    },
    [executeControlExerciseVideo, sendNapsterCommand]
  );

  /**
   * Step-by-Step Micro-Adjustment Coaching Handler:
   * Triggered when the user's live angle is slightly off from the current stage's stick-figure target.
   */
  const handleStageProgressCue = useCallback(
    ({ stageNumber, metricLabel, userAngle, targetAngle, directionCue }) => {
      setAvatarMoodState('coaching');
      sendNapsterCommand(
        {
          type: DataChannelMessageType.SEND_MESSAGE,
          data: {
            text: `[POSE_DELTA Stage ${stageNumber}] The user's live ${metricLabel} is currently ${userAngle}°, while the Stage ${stageNumber} stick-figure target is ${targetAngle}°. Coach them in 1 warm, concise sentence: "${directionCue}".`,
            role: 'system',
            trigger_response: true,
            delay: true,
          },
        },
        `Stage ${stageNumber} angle delta (${userAngle}° vs ${targetAngle}° target) -> sent micro-adjustment cue`
      );
    },
    [sendNapsterCommand]
  );

  /**
   * Step-by-Step Stage Mastery & Auto-Advance Handler:
   * Triggered when the user matches the current stage's target angle on webcam.
   */
  const handleStageCompleted = useCallback(
    ({
      completedStageNumber,
      completedTimestamp,
      matchedAngle,
      nextStageNumber,
      nextTimestamp,
      nextCue,
    }) => {
      setAvatarMoodState('celebrating');
      const nextMsg = nextStageNumber
        ? `[STAGE_COMPLETED Stage ${completedStageNumber}] The user just matched the Stage ${completedStageNumber} (${completedTimestamp}s) stick-figure angle at ${matchedAngle}°! Enthusiastically say "Perfect! You got Stage ${completedStageNumber} right!" and walk them into Stage ${nextStageNumber} (${nextTimestamp}s): "${nextCue}".`
        : `[STAGE_COMPLETED Stage ${completedStageNumber}] The user just matched the final Stage ${completedStageNumber} (${completedTimestamp}s) angle at ${matchedAngle}°! Celebrate warmly that they completed all 4 stages with great form!`;

      sendNapsterCommand(
        {
          type: DataChannelMessageType.SEND_MESSAGE,
          data: {
            text: nextMsg,
            role: 'system',
            trigger_response: true,
            delay: false,
          },
        },
        `Stage ${completedStageNumber} mastered (${matchedAngle}°) -> advancing to Stage ${
          nextStageNumber || 'Complete'
        }`
      );
    },
    [sendNapsterCommand]
  );

  const handleVideoSeeked = () => {
    const videoEl = exerciseVideoRef.current;
    if (videoEl && videoEl.currentTime < 0.5) {
      triggeredTimestampsRef.current = new Set();
      setSelectedTimestamp(null);
      dispatch(resetTriggeredCues());
    }
  };

  const handleFollowUpSessionClick = () => {
    if (sdkInstanceRef.current && typeof sdkInstanceRef.current.destroy === 'function') {
      try {
        sdkInstanceRef.current.destroy();
      } catch (_e) {
        // ignore
      }
      sdkInstanceRef.current = null;
    }
    dispatch(
      appendCommandLog({
        type: 'INSTANCE_DESTROY',
        payload: { externalClientId: userId, nextSession: sessionNumber + 1 },
        summary: `Called instance.destroy() and reconnecting with same externalClientId="${userId}"`,
      })
    );
    onStartFollowUpSession();
  };

  const handlePatientTriageAnswer = (answerText, isRedFlag = false) => {
    sendNapsterCommand(
      {
        type: DataChannelMessageType.SEND_MESSAGE,
        data: {
          text: answerText,
          role: 'user',
          trigger_response: true,
        },
      },
      `Patient triage response (Question #${triageStep})`
    );

    if (isRedFlag) {
      dispatch(triggerRedFlagStop());
      setAvatarMoodState('empathy_alert');
      return;
    }

    if (triageStep < 3) {
      dispatch(advanceTriageStep());
    } else {
      dispatch(advanceTriageStep());
      const defaultEx = condition.recommended_exercises?.[0] || 'cat_cow';
      handleImplicitExerciseTool(
        defaultEx,
        `Move slowly through a pain-free range to counter your ${condition.label}.`,
        `call_sim_${Date.now()}`
      );
    }
  };

  const moodRingClass =
    avatarMoodState === 'empathy_alert'
      ? 'border-rose-400 ring-4 ring-rose-500/20'
      : avatarMoodState === 'celebrating'
      ? 'border-emerald-400 ring-4 ring-emerald-500/20'
      : 'border-stone-200';

  return (
    <div className="space-y-6">
      {/* Clean Sub-Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/90 bg-white px-5 py-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBackToAnalyzer}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-500 hover:bg-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Movement Scan
          </button>

          <div className="h-4 w-px bg-stone-200" />

          <div className="text-xs text-slate-600">
            <span className="font-semibold text-slate-900">{condition.label}</span>
            <span className="ml-2 font-mono text-[11px] text-slate-400">
              Trunk {measuredMetrics.trunkLeanAngle}° • Reach{' '}
              {measuredMetrics.wristToShoulderElevation}° • Knee {measuredMetrics.kneeValgusAngle}°
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={isReconnecting}
          onClick={handleFollowUpSessionClick}
          className="inline-flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/80 px-4 py-2 text-xs font-bold text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isReconnecting ? 'animate-spin' : ''}`} />
          Start Follow-Up Session (Test Cross-Session Memory)
        </button>
      </div>

      {/* Main 2-Column Studio: Left (4 Cols) = 4:5 Portrait Avatar Frame, Right (8 Cols) = Triage & 3-Pane Composite Studio */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN (4 Cols): Maya Lin 4:5 Portrait Video Studio (No fixed note card underneath) */}
        <div className="flex flex-col justify-between rounded-3xl border border-stone-200/90 bg-white p-5 shadow-sm lg:col-span-4">
          <div>
            {/* Studio Header */}
            <div className="mb-3.5 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900">Maya Lin</h2>
                  {isFollowUpSession && (
                    <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[10px] font-bold text-violet-700">
                      Session #{sessionNumber} • Memory Active
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Ask Anything • Real-Time Pose &amp; Pain Reflex
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                {avatarMoodState === 'empathy_alert' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white shadow-sm">
                    Empathy Check-In
                  </span>
                )}
                {avatarMoodState === 'celebrating' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white shadow-sm">
                    Stage Matched ✓
                  </span>
                )}
                {isAvatarSpeaking && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-2.5 py-1 text-[10px] font-bold text-white shadow-sm">
                    <span className="h-2 w-2 animate-ping rounded-full bg-white" />
                    Speaking
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    sdkStatus === 'connected'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                      : 'bg-teal-50 text-teal-700 ring-1 ring-teal-600/15'
                  }`}
                >
                  <Radio className="h-3 w-3 animate-pulse" />
                  {sdkStatus === 'connected' ? 'v2 Live' : 'Studio'}
                </span>
              </div>
            </div>

            {/* 4:5 Portrait Napster Web SDK Mount Container with Dynamic Emotional Halo */}
            <div
              className={`relative min-h-[500px] w-full overflow-hidden rounded-2xl border-2 bg-slate-950 shadow-inner transition-all duration-300 ${moodRingClass}`}
            >
              <div ref={sdkContainerRef} className="h-[500px] w-full" />

              {sdkStatus !== 'connected' && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center text-white">
                  <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-teal-400/50 bg-teal-500/15">
                    <Sparkles className="h-8 w-8 text-teal-300" />
                  </div>
                  <div className="mt-3 text-sm font-bold">Connecting to Maya Lin...</div>
                  <p className="mt-1 max-w-xs text-xs text-slate-400">
                    {demoFallback
                      ? 'Interactive simulator mode active. Use the triage & exercise controls on the right.'
                      : 'Allow microphone access when prompted by your browser to begin live voice coaching.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (8 Cols): Guided Check-In Stepper + 3-Pane Step-by-Step Composite Exercise Studio */}
        <div className="flex flex-col justify-between space-y-6 lg:col-span-8">
          {/* CARD 1: 3-Step Empathetic Check-In & Red-Flag Safety Screen */}
          <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                  Phase 1 • Guided Check-In (Or Ask Maya Anything by Voice)
                </span>
                <h3 className="mt-0.5 text-lg font-bold text-slate-900">
                  One-by-One Movement &amp; Safety Interview
                </h3>
              </div>

              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  redFlagTriggered
                    ? 'bg-rose-100 text-rose-800'
                    : triageStep <= 3
                    ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-600/15'
                    : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                }`}
              >
                {redFlagTriggered
                  ? 'Stopped — Physician Referral Recommended'
                  : triageStep <= 3
                  ? `Question ${triageStep} of 3`
                  : 'Safety Check Cleared ✓'}
              </span>
            </div>

            {/* 3-Step Horizontal Stepper Bar */}
            <div className="mt-4 grid grid-cols-3 gap-2">
              {TRIAGE_STEP_LABELS.map((stepLabel, idx) => {
                const qNum = idx + 1;
                const isCurrent = triageStep === qNum && !redFlagTriggered;
                const isDone = triageStep > qNum && !redFlagTriggered;
                return (
                  <div
                    key={stepLabel}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      isCurrent
                        ? 'border-teal-600 bg-teal-50/70 text-teal-900'
                        : isDone
                        ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800'
                        : 'border-stone-200/70 bg-stone-50/60 text-slate-400'
                    }`}
                  >
                    <span>{stepLabel}</span>
                    {isDone && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                  </div>
                );
              })}
            </div>

            {/* Red-Flag Escalation Alert */}
            {redFlagTriggered ? (
              <div className="mt-4 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900">
                <div className="flex items-center gap-2 text-sm font-bold text-rose-800">
                  <AlertOctagon className="h-4 w-4 shrink-0 text-rose-600" />
                  Exercise Stopped — Red-Flag Medical Safety Rule
                </div>
                <p className="mt-1.5 leading-relaxed text-rose-800">
                  Because numbness, radiating nerve discomfort, or acute trauma was mentioned, Maya
                  has halted all exercises. Please consult a licensed physician or physical
                  therapist before performing corrective routines.
                </p>
              </div>
            ) : (
              /* Active Question Highlight Box */
              <div className="mt-4 rounded-2xl border border-stone-200/90 bg-stone-50/80 p-4">
                {triageStep <= 3 ? (
                  <>
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                      <span>Current Question from Maya (Answer by voice or click below)</span>
                      {triageStep === 3 && (
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Mandatory Nerve &amp; Trauma Screen
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-sm font-medium leading-relaxed text-slate-900">
                      &ldquo;{condition.follow_up_script[triageStep - 1]}&rdquo;
                    </p>
                  </>
                ) : (
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      All 3 check-in questions completed with no red-flag symptoms. Follow the
                      step-by-step form stages below!
                    </span>
                  </div>
                )}

                {/* Quick Voice-Free Simulation Buttons for Judges */}
                <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-stone-200/80 pt-3">
                  {triageStep <= 3 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          handlePatientTriageAnswer(
                            triageStep === 3
                              ? 'No numbness, no tingling, no radiating pain, and no sudden injury.'
                              : 'Yes, I feel that tightness mostly after sitting or reaching during the day.',
                            false
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-teal-700"
                      >
                        Reply Safely to Q#{triageStep}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handlePatientTriageAnswer(
                            'I actually feel pins-and-needles numbness and sharp shooting pain.',
                            true
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                      >
                        Simulate Red-Flag Symptom
                      </button>
                    </>
                  )}

                  <div className="ml-auto flex items-center gap-1.5">
                    {condition.recommended_exercises.map((exId) => (
                      <button
                        key={exId}
                        type="button"
                        onClick={() =>
                          handleImplicitExerciseTool(
                            exId,
                            `Focus on smooth spinal & scapular control to offload your ${condition.label}.`,
                            `call_manual_${Date.now()}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-teal-500 hover:text-teal-700"
                      >
                        <Play className="h-3 w-3 fill-current text-teal-600" />
                        Play {exId.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CARD 2: Voice-Reactive 3-Pane Composite Exercise Studio (Reference + 2D Stick Figure + Live Webcam Mirror) */}
          <ExerciseSplitStudio
            activeExercise={activeExercise}
            triggeredCues={triggeredCues}
            selectedTimestamp={selectedTimestamp}
            studioViewMode={studioViewMode}
            onChangeViewMode={(mode) => {
              setStudioViewMode(mode);
              setLatestToolToast(`Switched reference view to "${mode.replace('_', ' ')}"`);
            }}
            playbackRate={playbackRate}
            onToggleSlowMotion={() => {
              const nextAction = playbackRate < 1 ? 'normal_speed' : 'slow_motion';
              executeControlExerciseVideo(nextAction, null, 'User toggled speed control');
            }}
            isPlaying={isPlaying}
            onTogglePlayPause={() => {
              const nextAction = isPlaying ? 'pause' : 'play';
              executeControlExerciseVideo(nextAction, null, 'User toggled playback');
            }}
            exerciseVideoRef={exerciseVideoRef}
            humanVideoRef={humanVideoRef}
            onTimeUpdate={handleVideoTimeUpdate}
            onSeeked={handleVideoSeeked}
            onInspectTimestampCue={handleInspectTimestampCue}
            onLiveMirrorMetrics={(m) => {
              liveMirrorMetricsRef.current = m;
            }}
            onLiveCameraPersonState={(isDetected, liveMetrics) => {
              const prevDetected = liveCameraPersonDetectedRef.current;
              liveCameraPersonDetectedRef.current = isDetected;
              if (isDetected && liveMetrics) {
                sendNapsterCommand(
                  {
                    type: DataChannelMessageType.SEND_MESSAGE,
                    data: {
                      text: `[LIVE_CAMERA_POSE_STREAM] liveCameraDetected: true. The user is visible in their laptop camera right now! Live angles from laptop cam: Trunk Lean ${liveMetrics.trunkLeanAngle}°, Arm Elevation ${liveMetrics.wristToShoulderElevation}°, Knee Valgus ${liveMetrics.kneeValgusAngle}°.`,
                      role: 'system',
                      trigger_response: false,
                    },
                  },
                  `Streamed live laptop camera angles to Maya (Trunk ${liveMetrics.trunkLeanAngle}°, Reach ${liveMetrics.wristToShoulderElevation}°, Knee ${liveMetrics.kneeValgusAngle}°)`
                );
              } else if (prevDetected && !isDetected) {
                sendNapsterCommand(
                  {
                    type: DataChannelMessageType.SEND_MESSAGE,
                    data: {
                      text: '[LIVE_CAMERA_STATUS] liveCameraDetected: false. The user is currently NOT visible in the laptop camera frame. Do not claim you can see their posture until liveCameraDetected is true again.',
                      role: 'system',
                      trigger_response: false,
                    },
                  },
                  'Laptop camera lost person in frame -> notified Maya (liveCameraDetected: false)'
                );
              }
            }}
            onSuddenPostureDrop={handleSuddenPostureDrop}
            onVocalPainDetected={handleVocalPainDetected}
            onStageProgressCue={handleStageProgressCue}
            onStageCompleted={handleStageCompleted}
            onRequestPoseCheck={(liveM) => {
              const snapshot = liveM || liveMirrorMetricsRef.current;
              executeAnalyzePatientPose('full_body', 'User requested live posture check');
              if (!liveCameraPersonDetectedRef.current || !snapshot) {
                sendNapsterCommand(
                  {
                    type: DataChannelMessageType.SEND_MESSAGE,
                    data: {
                      text: '[LIVE_CAMERA_STATUS] The user asked for a posture check, but liveCameraDetected is currently false (no person visible in the laptop camera frame). Tell them kindly that you cannot see them on their laptop camera yet and ask them to step into the camera frame.',
                      role: 'system',
                      trigger_response: true,
                      delay: false,
                    },
                  },
                  'Posture check requested while no person in laptop camera frame'
                );
                return;
              }
              sendNapsterCommand(
                {
                  type: DataChannelMessageType.SEND_MESSAGE,
                  data: {
                    text: `[LIVE_POSE_CHECK] Please analyze my live laptop camera posture right now (liveCameraDetected: true): Trunk Lean ${snapshot.trunkLeanAngle}°, Overhead Reach ${snapshot.wristToShoulderElevation}°, Knee Valgus ${snapshot.kneeValgusAngle}°. How am I doing for my ${condition.label}?`,
                    role: 'user',
                    trigger_response: true,
                    delay: false,
                  },
                },
                `User requested live laptop camera pose analysis (Trunk ${snapshot.trunkLeanAngle}°, Reach ${snapshot.wristToShoulderElevation}°, Knee ${snapshot.kneeValgusAngle}°)`
              );
            }}
            latestToolToast={latestToolToast}
            conditionKey={conditionKey}
          />
        </div>
      </div>
    </div>
  );
}
