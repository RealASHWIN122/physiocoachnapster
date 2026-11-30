import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronRight,
  Columns2,
  Eye,
  EyeOff,
  Gauge,
  HeartHandshake,
  Mic,
  Pause,
  Play,
  Sparkles,
  Video,
  Volume2,
  Youtube,
} from 'lucide-react';
import {
  computeBiomechanicalMetrics,
  drawPoseSkeletonOnCanvas,
} from '../utils/poseMath';

const STAGE_TARGETS_BY_EXERCISE = {
  wall_angels: [
    {
      metricKey: 'wristToShoulderElevation',
      metricLabel: 'Arm Elevation',
      targetAngle: 90,
      tolerance: 14,
      upVerb: 'Move your arms slightly up',
      downVerb: 'Lower your elbows slightly',
    },
    {
      metricKey: 'wristToShoulderElevation',
      metricLabel: 'Overhead Slide',
      targetAngle: 120,
      tolerance: 14,
      upVerb: 'Slide your arms slightly higher along the wall',
      downVerb: 'Lower your arms slightly toward 120°',
    },
    {
      metricKey: 'wristToShoulderElevation',
      metricLabel: 'Top Wall Reach',
      targetAngle: 142,
      tolerance: 15,
      upVerb: 'Reach your wrists slightly higher overhead',
      downVerb: 'Relax your shoulders slightly down from your ears',
    },
    {
      metricKey: 'wristToShoulderElevation',
      metricLabel: 'Controlled Return',
      targetAngle: 95,
      tolerance: 14,
      upVerb: 'Lift elbows slightly to 90° goalpost height',
      downVerb: 'Glide your elbows smoothly down toward your ribs',
    },
  ],
  cat_cow: [
    {
      metricKey: 'trunkLeanAngle',
      metricLabel: 'Thoracic Extension',
      targetAngle: 35,
      tolerance: 14,
      upVerb: 'Tilt your pelvis slightly forward and lift your chest',
      downVerb: 'Ease off the arch slightly to keep your lower back comfortable',
    },
    {
      metricKey: 'trunkLeanAngle',
      metricLabel: 'Mid-Back Arch',
      targetAngle: 58,
      tolerance: 14,
      upVerb: 'Round your mid-back slightly higher toward the ceiling',
      downVerb: 'Soften the spinal flexion slightly',
    },
    {
      metricKey: 'trunkLeanAngle',
      metricLabel: 'Segmental Flexion',
      targetAngle: 65,
      tolerance: 15,
      upVerb: 'Tuck your chin and tailbone slightly more',
      downVerb: 'Relax your neck tension slightly',
    },
    {
      metricKey: 'trunkLeanAngle',
      metricLabel: 'Neutral Tabletop',
      targetAngle: 42,
      tolerance: 14,
      upVerb: 'Lengthen your spine slightly toward neutral tabletop',
      downVerb: 'Settle your spine back to a flat neutral line',
    },
  ],
  bird_dog: [
    {
      metricKey: 'trunkLeanAngle',
      metricLabel: 'Neutral Tabletop Spine',
      targetAngle: 40,
      tolerance: 14,
      upVerb: 'Stack your shoulders and hips into a neutral tabletop angle',
      downVerb: 'Level your torso parallel to the mat',
    },
    {
      metricKey: 'wristToShoulderElevation',
      metricLabel: 'Forward Arm Reach',
      targetAngle: 105,
      tolerance: 15,
      upVerb: 'Raise your reaching arm slightly higher toward parallel',
      downVerb: 'Lower your reaching arm slightly so your lower back stays flat',
    },
    {
      metricKey: 'wristToShoulderElevation',
      metricLabel: 'Full Extension Hold',
      targetAngle: 125,
      tolerance: 15,
      upVerb: 'Extend your arm and opposite heel slightly longer',
      downVerb: 'Lower slightly to prevent lumbar arching',
    },
    {
      metricKey: 'wristToShoulderElevation',
      metricLabel: 'Controlled Return',
      targetAngle: 85,
      tolerance: 15,
      upVerb: 'Keep your shoulder supported as you return',
      downVerb: 'Bring your hand and knee smoothly back under your frame',
    },
  ],
};

const FALLBACK_EXERCISE = {
  exerciseId: 'cat_cow',
  name: 'Segmental Cat-Cow Spinal Mobilization',
  videoUrl: '/videos/cat_cow.mp4',
  humanVideoUrl: '/videos/human/cat_cow_human.mp4',
  youtubeVideoId: 'T0MsxeAROUQ',
  youtubeTitle: 'MedBridge PT — How to Do the Cat-Cow Stretch',
  patientFocusNote:
    'Step into your laptop camera view so Maya can watch your real posture and guide each stage step-by-step.',
  cues: [
    {
      timestamp: 2.0,
      visual_cue:
        'Pelvis tilts anteriorly from the tailbone first, creating a gentle thoracic extension while shoulders draw away from the ears.',
    },
    {
      timestamp: 4.0,
      visual_cue:
        'Tailbone tucks smoothly under as the mid-back rounds upward toward the ceiling to decompress the lumbar segments.',
    },
    {
      timestamp: 6.0,
      visual_cue:
        'Neck relaxes with chin drawing lightly inward so the entire spine flexes evenly without forcing end-range pressure.',
    },
    {
      timestamp: 8.0,
      visual_cue:
        'Spine returns vertebra-by-vertebra to a balanced neutral tabletop position synchronized with a slow exhale.',
    },
  ],
};

const PAIN_SOUND_REGEX =
  /\b(ow+|ouch|ugh+|aah+|ah+|argh+|ooh+|hiss|hurts?|hurt|pinch|pinching|pain|painful|sharp|stop)\b/i;

export default function ExerciseSplitStudio({
  activeExercise,
  selectedTimestamp,
  studioViewMode,
  onChangeViewMode,
  playbackRate,
  onToggleSlowMotion,
  isPlaying,
  onTogglePlayPause,
  exerciseVideoRef,
  humanVideoRef,
  onTimeUpdate,
  onSeeked,
  onInspectTimestampCue,
  onLiveMirrorMetrics,
  onLiveCameraPersonState,
  onSuddenPostureDrop,
  onVocalPainDetected,
  onStageProgressCue,
  onStageCompleted,
  latestToolToast,
  conditionKey,
}) {
  // Always have an exercise loaded so Live Laptop Cam, YouTube Footage, Human Footage, and 2D Stick Figure NEVER disappear
  const exercise = activeExercise || FALLBACK_EXERCISE;

  const mirrorVideoRef = useRef(null);
  const mirrorCanvasRef = useRef(null);
  const mirrorStreamRef = useRef(null);
  const mirrorLandmarkerRef = useRef(null);
  const mirrorRafRef = useRef(null);

  const angleHistoryRef = useRef([]);
  const lastSuddenDropTimeRef = useRef(0);
  const lastDeltaCoachingTimeRef = useRef(0);
  const lastCameraTelemetryTimeRef = useRef(0);
  const personDetectedRef = useRef(false);
  const stageHoldStartRef = useRef(null);

  const [mirrorStatus, setMirrorStatus] = useState('idle'); // 'idle' | 'loading' | 'active' | 'error'
  const [mirrorError, setMirrorError] = useState('');
  const [personInFrame, setPersonInFrame] = useState(false);
  const [liveMirrorMetrics, setLiveMirrorMetrics] = useState(null);
  const [showBothYoutubeAndHuman, setShowBothYoutubeAndHuman] = useState(true);

  // Step-by-step Guided Stage state (0..3 corresponding to 2.0s, 4.0s, 6.0s, 8.0s)
  const [currentStageIdx, setCurrentStageIdx] = useState(0);
  const [completedStages, setCompletedStages] = useState([]);
  const [stageMatchProgress, setStageMatchProgress] = useState(0); // 0..100
  const [liveFormFeedback, setLiveFormFeedback] = useState('');
  const [painAlertBanner, setPainAlertBanner] = useState(null);

  const cues = exercise.cues || FALLBACK_EXERCISE.cues;
  const exerciseId = exercise.exerciseId || 'cat_cow';
  const stageTargets =
    STAGE_TARGETS_BY_EXERCISE[exerciseId] || STAGE_TARGETS_BY_EXERCISE.wall_angels;
  const activeStageTarget = stageTargets[currentStageIdx] || stageTargets[0];
  const activeStageCue = cues[currentStageIdx] || cues[0];

  useEffect(() => {
    setCurrentStageIdx(0);
    setCompletedStages([]);
    setStageMatchProgress(0);
    setPainAlertBanner(null);
    stageHoldStartRef.current = null;
  }, [exercise.exerciseId]);

  useEffect(() => {
    if (selectedTimestamp && cues.length > 0) {
      const idx = cues.findIndex((c) => Math.abs(c.timestamp - selectedTimestamp) < 0.5);
      if (idx !== -1 && idx !== currentStageIdx) {
        setCurrentStageIdx(idx);
        stageHoldStartRef.current = null;
        setStageMatchProgress(0);
      }
    }
  }, [selectedTimestamp, cues, currentStageIdx]);

  useEffect(() => {
    if (exerciseVideoRef.current) {
      exerciseVideoRef.current.playbackRate = playbackRate;
    }
    if (humanVideoRef.current) {
      humanVideoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, exercise, studioViewMode, exerciseVideoRef, humanVideoRef]);

  const jumpToStage = useCallback(
    (nextIdx) => {
      if (!cues[nextIdx]) return;
      const targetCue = cues[nextIdx];
      setCurrentStageIdx(nextIdx);
      setStageMatchProgress(0);
      stageHoldStartRef.current = null;

      if (exerciseVideoRef.current) {
        exerciseVideoRef.current.currentTime = targetCue.timestamp;
      }
      if (humanVideoRef.current) {
        humanVideoRef.current.currentTime = targetCue.timestamp;
      }
    },
    [cues, exerciseVideoRef, humanVideoRef]
  );

  const completeCurrentStageAndAdvance = useCallback(
    (idxToComplete, liveAngleVal) => {
      const stageCue = cues[idxToComplete];
      if (!stageCue) return;

      setCompletedStages((prev) =>
        prev.includes(idxToComplete) ? prev : [...prev, idxToComplete]
      );
      setStageMatchProgress(100);
      stageHoldStartRef.current = null;

      const nextIdx = idxToComplete < cues.length - 1 ? idxToComplete + 1 : idxToComplete;
      const nextCue = cues[nextIdx];

      if (onStageCompleted) {
        onStageCompleted({
          completedStageNumber: idxToComplete + 1,
          completedTimestamp: stageCue.timestamp,
          completedCue: stageCue.visual_cue,
          matchedAngle: liveAngleVal,
          nextStageNumber: idxToComplete < cues.length - 1 ? nextIdx + 1 : null,
          nextTimestamp: nextCue?.timestamp || null,
          nextCue: nextCue?.visual_cue || null,
        });
      }

      if (idxToComplete < cues.length - 1) {
        setTimeout(() => {
          jumpToStage(nextIdx);
        }, 900);
      }
    },
    [cues, jumpToStage, onStageCompleted]
  );

  // Browser Web Speech API listener for vocal pain sounds ("ow", "ouch", "ugh", "aah", "hurts")
  useEffect(() => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return undefined;

    let recognition = null;
    let active = true;

    try {
      recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onresult = (event) => {
        if (!active) return;
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i][0]?.transcript?.trim() || '';
          if (PAIN_SOUND_REGEX.test(transcript)) {
            const now = Date.now();
            if (now - lastSuddenDropTimeRef.current > 5000) {
              lastSuddenDropTimeRef.current = now;
              setPainAlertBanner({
                type: 'vocal_pain',
                title: `Vocal Pain / Wince Detected ("${transcript}")`,
                detail:
                  'Maya paused the exercise to check if that movement caused pain or pinching.',
              });
              if (onVocalPainDetected) {
                onVocalPainDetected(transcript);
              }
            }
          }
        }
      };

      recognition.start();
    } catch (_e) {
      // Handled by WebRTC transcript matcher in ConsultationRoom
    }

    return () => {
      active = false;
      if (recognition) {
        try {
          recognition.stop();
        } catch (_e) {
          // ignore
        }
      }
    };
  }, [onVocalPainDetected]);

  /**
   * Always-On Live Laptop Webcam + MediaPipe PoseLandmarker Loop:
   * Starts immediately on mount so Maya ONLY answers about posture when she actually sees
   * the user's body in the laptop webcam stream (`personInFrame === true`).
   */
  const startLiveLaptopCamera = useCallback(async () => {
    try {
      setMirrorStatus('loading');
      setMirrorError('');

      if (mirrorStreamRef.current) {
        mirrorStreamRef.current.getTracks().forEach((t) => t.stop());
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 360, facingMode: 'user' },
        audio: false,
      });

      mirrorStreamRef.current = stream;
      if (mirrorVideoRef.current) {
        mirrorVideoRef.current.srcObject = stream;
        await mirrorVideoRef.current.play().catch(() => {});
      }

      if (!mirrorLandmarkerRef.current) {
        const vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
        );
        mirrorLandmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
        });
      }

      setMirrorStatus('active');
    } catch (err) {
      setMirrorStatus('error');
      setPersonInFrame(false);
      personDetectedRef.current = false;
      if (onLiveCameraPersonState) {
        onLiveCameraPersonState(false, null);
      }
      setMirrorError(
        err?.message || 'Camera permission denied or no laptop webcam available.'
      );
    }
  }, [onLiveCameraPersonState]);

  useEffect(() => {
    startLiveLaptopCamera();
    return () => {
      if (mirrorRafRef.current) {
        cancelAnimationFrame(mirrorRafRef.current);
        mirrorRafRef.current = null;
      }
      if (mirrorStreamRef.current) {
        mirrorStreamRef.current.getTracks().forEach((t) => t.stop());
        mirrorStreamRef.current = null;
      }
    };
  }, [startLiveLaptopCamera]);

  // Run 30fps MediaPipe detection and stream actual laptop camera state to Maya
  useEffect(() => {
    if (mirrorStatus !== 'active') return undefined;
    let cancelled = false;
    let lastVideoTime = -1;

    const detectLoop = () => {
      if (cancelled) return;
      const videoEl = mirrorVideoRef.current;
      const canvasEl = mirrorCanvasRef.current;
      const landmarker = mirrorLandmarkerRef.current;

      if (videoEl && canvasEl && landmarker && videoEl.readyState >= 2) {
        if (videoEl.currentTime !== lastVideoTime) {
          lastVideoTime = videoEl.currentTime;
          const now = performance.now();
          const result = landmarker.detectForVideo(videoEl, now);
          const ctx = canvasEl.getContext('2d');
          canvasEl.width = videoEl.videoWidth || 640;
          canvasEl.height = videoEl.videoHeight || 360;

          if (result?.landmarks?.[0]) {
            const lm = result.landmarks[0];
            const computed = computeBiomechanicalMetrics(lm);
            setLiveMirrorMetrics(computed);
            if (onLiveMirrorMetrics) {
              onLiveMirrorMetrics(computed);
            }

            // Notify Maya as soon as the laptop camera sees the user (and stream updates every 3.5s)
            const wasDetected = personDetectedRef.current;
            personDetectedRef.current = true;
            setPersonInFrame(true);
            if (!wasDetected || Date.now() - lastCameraTelemetryTimeRef.current > 3500) {
              lastCameraTelemetryTimeRef.current = Date.now();
              if (onLiveCameraPersonState) {
                onLiveCameraPersonState(true, computed);
              }
            }

            drawPoseSkeletonOnCanvas(
              ctx,
              canvasEl.width,
              canvasEl.height,
              lm,
              computed,
              conditionKey || 'lumbar_flexion_compensation',
              false
            );

            // 1. SUDDEN POSTURE DROP DETECTOR (>90° arm elevation -> sharp drop >=28° in <1000ms)
            const currentReach = computed.wristToShoulderElevation;
            const history = angleHistoryRef.current;
            history.push({ t: now, reach: currentReach, trunk: computed.trunkLeanAngle });
            while (history.length > 0 && now - history[0].t > 1100) {
              history.shift();
            }

            const peakSample = history.reduce(
              (max, s) => (s.reach > max.reach ? s : max),
              history[0]
            );

            if (
              peakSample &&
              peakSample.reach >= 92 &&
              peakSample.reach - currentReach >= 28 &&
              Date.now() - lastSuddenDropTimeRef.current > 6000
            ) {
              lastSuddenDropTimeRef.current = Date.now();
              const peakRounded = Math.round(peakSample.reach);
              const currRounded = Math.round(currentReach);
              setPainAlertBanner({
                type: 'sudden_drop',
                title: `Sudden Arm Drop Detected on Laptop Cam (${peakRounded}° → ${currRounded}°)`,
                detail:
                  'You raised your arm above 90° and dropped it suddenly. Maya paused the exercise to ask if that position hurt.',
              });
              if (onSuddenPostureDrop) {
                onSuddenPostureDrop({
                  peakAngle: peakRounded,
                  currentAngle: currRounded,
                });
              }
            }

            // 2. STEP-BY-STEP TARGET ANGLE MATCHING & DIRECTIONAL COACHING
            if (activeStageTarget) {
              const userAngle = Number(computed[activeStageTarget.metricKey] || 0);
              const delta = activeStageTarget.targetAngle - userAngle;
              const absDelta = Math.abs(delta);

              if (absDelta <= activeStageTarget.tolerance) {
                if (!stageHoldStartRef.current) {
                  stageHoldStartRef.current = now;
                }
                const heldMs = now - stageHoldStartRef.current;
                const pct = Math.min(100, Math.round((heldMs / 1100) * 100));
                setStageMatchProgress(pct);
                setLiveFormFeedback(
                  `Perfect alignment (${Math.round(userAngle)}° vs ${
                    activeStageTarget.targetAngle
                  }° stick-figure target)! Hold steady... ${pct}%`
                );

                if (heldMs >= 1100 && !completedStages.includes(currentStageIdx)) {
                  completeCurrentStageAndAdvance(currentStageIdx, Math.round(userAngle));
                }
              } else {
                stageHoldStartRef.current = null;
                setStageMatchProgress(Math.max(10, Math.round(100 - absDelta * 1.4)));
                const directionCue =
                  delta > 0
                    ? `${activeStageTarget.upVerb} (+${Math.round(absDelta)}° to reach ${
                        activeStageTarget.targetAngle
                      }°)`
                    : `${activeStageTarget.downVerb} (-${Math.round(absDelta)}° toward ${
                        activeStageTarget.targetAngle
                      }°)`;
                setLiveFormFeedback(directionCue);

                if (Date.now() - lastDeltaCoachingTimeRef.current > 7000) {
                  lastDeltaCoachingTimeRef.current = Date.now();
                  if (onStageProgressCue) {
                    onStageProgressCue({
                      stageNumber: currentStageIdx + 1,
                      metricLabel: activeStageTarget.metricLabel,
                      userAngle: Math.round(userAngle),
                      targetAngle: activeStageTarget.targetAngle,
                      directionCue,
                    });
                  }
                }
              }
            }
          } else {
            ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
            if (personDetectedRef.current) {
              personDetectedRef.current = false;
              setPersonInFrame(false);
              if (onLiveCameraPersonState) {
                onLiveCameraPersonState(false, null);
              }
            }
          }
        }
      }
      mirrorRafRef.current = requestAnimationFrame(detectLoop);
    };

    mirrorRafRef.current = requestAnimationFrame(detectLoop);
    return () => {
      cancelled = true;
      if (mirrorRafRef.current) {
        cancelAnimationFrame(mirrorRafRef.current);
        mirrorRafRef.current = null;
      }
    };
  }, [
    mirrorStatus,
    conditionKey,
    activeStageTarget,
    currentStageIdx,
    completedStages,
    completeCurrentStageAndAdvance,
    onLiveMirrorMetrics,
    onLiveCameraPersonState,
    onSuddenPostureDrop,
    onStageProgressCue,
  ]);

  const handlePrimaryTimeUpdate = () => {
    const primary = exerciseVideoRef.current;
    const human = humanVideoRef.current;
    if (primary && human) {
      if (Math.abs(human.currentTime - primary.currentTime) > 0.25) {
        human.currentTime = primary.currentTime;
      }
    }
    onTimeUpdate();
  };

  const handlePrimarySeeked = () => {
    const primary = exerciseVideoRef.current;
    const human = humanVideoRef.current;
    if (primary && human) {
      human.currentTime = primary.currentTime;
    }
    onSeeked();
  };

  const handlePrimaryPlay = () => {
    if (humanVideoRef.current) {
      humanVideoRef.current.currentTime = exerciseVideoRef.current?.currentTime || 0;
      humanVideoRef.current.playbackRate = playbackRate;
      humanVideoRef.current.play().catch(() => {});
    }
  };

  const handlePrimaryPause = () => {
    if (humanVideoRef.current) {
      humanVideoRef.current.pause();
    }
  };

  return (
    <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
      {/* Header Row with Live Laptop Camera Grounding Badge */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Video className="h-4 w-4 text-teal-600" />
          <h3 className="text-base font-bold text-slate-900">
            {exercise.name} — Live Camera + YouTube Reference + 2D Stick Figure
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              personInFrame
                ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20'
                : 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20'
            }`}
          >
            {personInFrame ? (
              <>
                <Eye className="h-3.5 w-3.5 text-emerald-600" />
                Maya Sees Your Laptop Cam ✓
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5 text-amber-600" />
                Waiting for Your Body in Laptop Cam...
              </>
            )}
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800 ring-1 ring-teal-600/15">
            <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
            Stage {currentStageIdx + 1} of {cues.length} ({completedStages.length}/{cues.length}{' '}
            Mastered)
          </span>
        </div>
      </div>

      {/* Multimodal Pain / Sudden Drop Alert Banner */}
      {painAlertBanner && (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 shadow-sm">
          <div className="flex items-start gap-2.5">
            <HeartHandshake className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <div className="font-bold text-rose-800">{painAlertBanner.title}</div>
              <p className="mt-0.5 text-rose-700">{painAlertBanner.detail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPainAlertBanner(null)}
            className="shrink-0 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live Maya Tool Action Toast */}
      {latestToolToast && (
        <div className="mb-3 flex items-center gap-2 rounded-2xl border border-violet-200 bg-violet-50/90 px-3.5 py-2 text-xs font-medium text-violet-900">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-600" />
          <span>{latestToolToast}</span>
        </div>
      )}

      <div className="space-y-4">
        {/* ALWAYS-VISIBLE MULTI-PANE STUDIO:
            1. YOUR LIVE LAPTOP CAMERA FOOTAGE (with MediaPipe Skeleton)
            2. YOUTUBE PT REFERENCE FOOTAGE (always visible or toggleable alongside Real Human Studio Demo)
            3. 2D BIOMECHANICAL STICK-FIGURE TARGET REPRESENTATION */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* PANE 1: YOUR LIVE LAPTOP CAMERA FOOTAGE + MEDIAPIPE SKELETON */}
          <div className="flex flex-col overflow-hidden rounded-2xl border-2 border-indigo-500/60 bg-slate-950 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200">
              <span className="flex items-center gap-1.5">
                <Camera className="h-3.5 w-3.5 text-indigo-400" />
                <span>1. Your Live Laptop Camera Footage</span>
                <Mic className="h-3 w-3 text-rose-400" title="Vocal pain reflex active" />
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  personInFrame
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {personInFrame ? '33-Pt Pose Locked ✓' : 'Step Into Frame'}
              </span>
            </div>

            <div className="relative aspect-video w-full bg-slate-950">
              <video
                ref={mirrorVideoRef}
                muted
                playsInline
                className="h-full w-full -scale-x-100 object-cover"
              />
              <canvas
                ref={mirrorCanvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100"
              />

              {mirrorStatus === 'loading' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 text-xs text-slate-300">
                  <Camera className="mb-2 h-6 w-6 animate-pulse text-teal-400" />
                  Starting your live laptop webcam &amp; MediaPipe pose tracker...
                </div>
              )}

              {mirrorStatus === 'error' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-4 text-center text-xs text-rose-300">
                  <CameraOff className="mb-2 h-6 w-6 text-rose-400" />
                  <p className="font-semibold">Laptop Camera Blocked or Unavailable</p>
                  <p className="mt-1 text-[11px] text-slate-400">{mirrorError}</p>
                  <button
                    type="button"
                    onClick={startLiveLaptopCamera}
                    className="mt-2.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-500"
                  >
                    Retry Laptop Camera
                  </button>
                </div>
              )}

              {mirrorStatus === 'active' && !personInFrame && (
                <div className="pointer-events-none absolute inset-x-3 bottom-2 rounded-xl border border-amber-400/40 bg-slate-950/85 px-3 py-1.5 text-center text-[11px] font-medium text-amber-200 backdrop-blur-sm">
                  Step back slightly so your upper body &amp; arms are visible to Maya
                </div>
              )}

              {liveMirrorMetrics && personInFrame && (
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between rounded-xl bg-slate-950/85 px-2.5 py-1.5 font-mono text-[10px] text-teal-200 backdrop-blur-sm">
                  <span>Trunk {liveMirrorMetrics.trunkLeanAngle}°</span>
                  <span>Arm Reach {liveMirrorMetrics.wristToShoulderElevation}°</span>
                  <span>Knee {liveMirrorMetrics.kneeValgusAngle}°</span>
                </div>
              )}
            </div>
          </div>

          {/* PANE 2: 2D BIOMECHANICAL STICK-FIGURE TARGET REPRESENTATION */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-slate-950 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200">
              <span>2. 2D Stick-Figure Target To Match</span>
              <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                Stage {currentStageIdx + 1} Target: {activeStageTarget?.targetAngle}°
              </span>
            </div>
            <video
              ref={exerciseVideoRef}
              src={exercise.videoUrl}
              onTimeUpdate={handlePrimaryTimeUpdate}
              onSeeked={handlePrimarySeeked}
              onPlay={handlePrimaryPlay}
              onPause={handlePrimaryPause}
              controls
              loop
              playsInline
              className="aspect-video w-full object-contain"
            />
          </div>

          {/* PANE 3: YOUTUBE PHYSICAL THERAPIST REFERENCE FOOTAGE (Always visible side-by-side!) */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-rose-500/40 bg-slate-950 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200">
              <span className="flex items-center gap-1.5 truncate">
                <Youtube className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span className="truncate">
                  3. {exercise.youtubeTitle || 'YouTube Physical Therapist Reference'}
                </span>
              </span>
              <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                YouTube Reference
              </span>
            </div>
            <div className="aspect-video w-full bg-black">
              {exercise.youtubeVideoId ? (
                <iframe
                  title={exercise.youtubeTitle || exercise.name}
                  src={`https://www.youtube.com/embed/${exercise.youtubeVideoId}?rel=0`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              ) : (
                <div className="flex h-full items-center justify-center p-4 text-xs text-slate-400">
                  YouTube demo unavailable for this exercise.
                </div>
              )}
            </div>
          </div>

          {/* PANE 4: REAL-LIFE HUMAN STUDIO REFERENCE FOOTAGE (Synced with 2D Stick Figure) */}
          {showBothYoutubeAndHuman && (
            <div className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-slate-950 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200">
                <span className="flex items-center gap-1.5">
                  <Columns2 className="h-3.5 w-3.5 text-teal-400" />
                  <span>4. Real-Life Human Studio Demo (Synced)</span>
                </span>
                <span className="rounded-full bg-teal-500/20 px-2 py-0.5 text-[10px] font-bold text-teal-300">
                  {playbackRate}x Synced
                </span>
              </div>
              <video
                ref={humanVideoRef}
                src={exercise.humanVideoUrl}
                muted
                loop
                playsInline
                className="aspect-video w-full object-cover"
              />
            </div>
          )}
        </div>

        {/* STEP-BY-STEP CURRENT STAGE COACHING & ANGLE MATCH BAR */}
        <div className="rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50/90 via-white to-sky-50/80 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-teal-600 px-2.5 py-1 font-mono text-xs font-bold text-white">
                STAGE {currentStageIdx + 1} ({activeStageCue?.timestamp.toFixed(1)}s)
              </span>
              <span className="text-xs font-bold text-slate-900">
                Target {activeStageTarget?.metricLabel}: {activeStageTarget?.targetAngle}° (±
                {activeStageTarget?.tolerance}°)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 font-semibold text-slate-700">
                Your Laptop Cam Angle:{' '}
                <strong className={personInFrame ? 'text-teal-700' : 'text-amber-600'}>
                  {liveMirrorMetrics && personInFrame
                    ? `${Math.round(liveMirrorMetrics[activeStageTarget.metricKey] || 0)}°`
                    : 'Step into laptop cam frame'}
                </strong>
              </span>

              <button
                type="button"
                onClick={onTogglePlayPause}
                className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1 font-sans text-xs font-semibold text-slate-700 shadow-sm hover:border-teal-500"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>

              <button
                type="button"
                onClick={onToggleSlowMotion}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-sans text-xs font-semibold shadow-sm ${
                  playbackRate < 1
                    ? 'border-amber-400 bg-amber-50 text-amber-800'
                    : 'border-stone-200 bg-white text-slate-700 hover:border-teal-500'
                }`}
              >
                <Gauge className="h-3.5 w-3.5" />
                {playbackRate < 1 ? '0.5x Slow-Mo' : '1.0x Speed'}
              </button>
            </div>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-slate-700">
            <strong>Stage Goal:</strong> {activeStageCue?.visual_cue}
          </p>

          {/* Live Directional Correction Instruction + Progress Bar */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200/80 bg-white px-3 py-2 text-xs">
            <span className="font-semibold text-teal-900">
              {liveFormFeedback ||
                `Match the 2D stick figure (${activeStageTarget?.upVerb} toward ${activeStageTarget?.targetAngle}°)`}
            </span>
            <div className="flex items-center gap-2">
              <div className="h-2 w-24 overflow-hidden rounded-full bg-stone-200">
                <div
                  className="h-full bg-teal-600 transition-all duration-300"
                  style={{ width: `${stageMatchProgress}%` }}
                />
              </div>
              <span className="font-mono text-[11px] font-bold text-teal-700">
                {stageMatchProgress}%
              </span>
            </div>
          </div>

          {/* Interactive Simulation & Stage Gate Controls */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-teal-100 pt-2.5">
            <button
              type="button"
              onClick={() =>
                completeCurrentStageAndAdvance(
                  currentStageIdx,
                  activeStageTarget?.targetAngle || 90
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Stage {currentStageIdx + 1} Matched • Proceed to Next Stage
              <ChevronRight className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                const simulatedAngle = (activeStageTarget?.targetAngle || 90) - 18;
                const cue = `${activeStageTarget?.upVerb} by ~18° to match the ${activeStageTarget?.targetAngle}° stick-figure target`;
                setLiveFormFeedback(cue);
                if (onStageProgressCue) {
                  onStageProgressCue({
                    stageNumber: currentStageIdx + 1,
                    metricLabel: activeStageTarget?.metricLabel || 'Arm Elevation',
                    userAngle: simulatedAngle,
                    targetAngle: activeStageTarget?.targetAngle || 90,
                    directionCue: cue,
                  });
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 transition hover:bg-teal-50"
            >
              <Activity className="h-3.5 w-3.5 text-teal-600" />
              Test Slight Angle Off (-18°)
            </button>

            <button
              type="button"
              onClick={() => {
                setPainAlertBanner({
                  type: 'sudden_drop',
                  title: 'Sudden Arm Drop Detected (108° → 54°)',
                  detail:
                    'You raised your arm above 90° and suddenly dropped it. Maya paused the exercise to ask if that position hurt.',
                });
                if (onSuddenPostureDrop) {
                  onSuddenPostureDrop({ peakAngle: 108, currentAngle: 54 });
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              Test &gt;90° Sudden Arm Drop
            </button>

            <button
              type="button"
              onClick={() => {
                setPainAlertBanner({
                  type: 'vocal_pain',
                  title: 'Vocal Pain Sound Detected ("Ow! That pinches")',
                  detail:
                    'Maya heard a painful vocalization during the movement and paused immediately to check on you.',
                });
                if (onVocalPainDetected) {
                  onVocalPainDetected('Ow! That pinches!');
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-800 transition hover:bg-rose-100"
            >
              <Volume2 className="h-3.5 w-3.5 text-rose-600" />
              Test Vocal Pain Sound (&ldquo;Ow!&rdquo;)
            </button>

            <button
              type="button"
              onClick={() => setShowBothYoutubeAndHuman((v) => !v)}
              className="ml-auto inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-teal-500"
            >
              {showBothYoutubeAndHuman ? 'Hide Studio Human Pane' : 'Show Studio Human Pane'}
            </button>
          </div>
        </div>

        {/* 4-Stage Step-by-Step Progression Track */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {cues.map((cue, idx) => {
            const isCurrentStage = currentStageIdx === idx;
            const isCompleted = completedStages.includes(idx);
            const stageTarget = stageTargets[idx] || stageTargets[0];
            return (
              <button
                key={cue.timestamp}
                type="button"
                onClick={() => {
                  jumpToStage(idx);
                  onInspectTimestampCue(cue);
                }}
                className={`group rounded-2xl border p-3.5 text-left text-xs transition ${
                  isCurrentStage
                    ? 'border-teal-600 bg-teal-50/90 text-slate-900 ring-2 ring-teal-500/20 shadow-sm'
                    : isCompleted
                    ? 'border-emerald-500/60 bg-emerald-50/40 text-slate-900 hover:border-emerald-600'
                    : 'border-stone-200/90 bg-stone-50/60 text-slate-600 hover:border-teal-500/60 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold">
                  <span
                    className={
                      isCurrentStage
                        ? 'text-teal-700'
                        : isCompleted
                        ? 'text-emerald-700'
                        : 'text-slate-500'
                    }
                  >
                    Stage {idx + 1} • {cue.timestamp.toFixed(1)}s ({stageTarget?.targetAngle}°{' '}
                    {stageTarget?.metricLabel})
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-sans text-[10px] font-semibold transition ${
                      isCurrentStage
                        ? 'bg-teal-700 text-white'
                        : isCompleted
                        ? 'bg-emerald-600 text-white'
                        : 'bg-stone-200/80 text-slate-700 group-hover:bg-teal-600 group-hover:text-white'
                    }`}
                  >
                    {isCurrentStage
                      ? 'Active Stage • Coaching Now'
                      : isCompleted
                      ? 'Stage Mastered ✓'
                      : 'Locked / Click to Practice'}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 leading-relaxed">{cue.visual_cue}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
