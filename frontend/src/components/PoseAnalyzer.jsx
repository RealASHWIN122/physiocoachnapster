import React, { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Play,
  Sparkles,
  Upload,
} from 'lucide-react';
import { setPoseAnalysisResult } from '../store';
import {
  SAMPLE_PATIENT_PRESETS,
  classifyMovementStruggle,
  computeBiomechanicalMetrics,
  drawPoseSkeletonOnCanvas,
  getSyntheticPresetLandmarks,
} from '../utils/poseMath';

const CONDITION_METADATA = {
  lumbar_flexion_compensation: {
    shortTag: 'Lower Back & Hip Hinge',
    label: 'Lower Back Overload (Forward Bend Compensation)',
    patientExplanation:
      'When you bend forward, your hips stay slightly guarded (<45° pelvis tilt), asking your lower spine to round further (>68° trunk lean) to complete the reach.',
    clinicalFocus: 'Segmental spinal decompression & deep core stabilization',
    primaryMetricLabel: 'Peak Trunk Flexion',
    normalRange: '< 45° with active hip hinge',
    recommendedNames: ['Segmental Cat-Cow', 'Quadruped Bird-Dog'],
  },
  shoulder_impingement_pattern: {
    shortTag: 'Overhead Shoulder Mobility',
    label: 'Upper Trap Shrug (Overhead Reach Asymmetry)',
    patientExplanation:
      'As your arm passes shoulder height (~105°), your shoulder blade elevates upward toward your ear with an 18° right-to-left asymmetry to clear the overhead arc.',
    clinicalFocus: 'Lower trapezius activation & ribcage-anchored overhead glide',
    primaryMetricLabel: 'Right/Left Reach Asymmetry',
    normalRange: '< 6° bilateral difference',
    recommendedNames: ['Scapular Wall Angels', 'Segmental Cat-Cow'],
  },
  knee_valgus_pattern: {
    shortTag: 'Lower Body Alignment',
    label: 'Medial Knee Drift (Dynamic Squat Valgus)',
    patientExplanation:
      'During the lower half of your squat descent, your knees drift inward (~14.8° frontal-plane angle) while your hips shift laterally to absorb load.',
    clinicalFocus: 'Lumbopelvic hip stability & lateral glute engagement',
    primaryMetricLabel: 'Frontal Knee Drift',
    normalRange: '< 5° medial deviation',
    recommendedNames: ['Quadruped Bird-Dog', 'Scapular Wall Angels'],
  },
};

export default function PoseAnalyzer({ onStartConsultation, isConnecting }) {
  const dispatch = useDispatch();
  const { conditionKey, measuredMetrics, selectedPreset } = useSelector((state) => state.session);

  const [inputMode, setInputMode] = useState('preset'); // 'preset' | 'upload' | 'webcam'
  const [landmarkerStatus, setLandmarkerStatus] = useState('initializing');
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState(null);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const landmarkerRef = useRef(null);
  const rafRef = useRef(null);
  const frameCountRef = useRef(0);

  // Initialize MediaPipe PoseLandmarker (runningMode: "VIDEO")
  useEffect(() => {
    let cancelled = false;
    async function initMediaPipe() {
      try {
        setLandmarkerStatus('initializing');
        const vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
        );
        const poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
        });
        if (!cancelled) {
          landmarkerRef.current = poseLandmarker;
          setLandmarkerStatus('ready');
        }
      } catch (_err) {
        if (!cancelled) {
          setLandmarkerStatus('fallback');
        }
      }
    }
    initMediaPipe();
    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const stopWebcam = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const tracks = videoRef.current.srcObject.getTracks();
      tracks.forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
  };

  const handleSelectPreset = (presetKey) => {
    stopWebcam();
    setInputMode('preset');
    frameCountRef.current = 0;

    const peakLandmarks = getSyntheticPresetLandmarks(presetKey, 1.75);
    const computed = computeBiomechanicalMetrics(peakLandmarks);
    dispatch(
      setPoseAnalysisResult({
        selectedPreset: presetKey,
        conditionKey: presetKey,
        measuredMetrics: {
          ...computed,
          confidenceScore: 97,
          framesAnalyzed: 60,
        },
      })
    );
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopWebcam();
    setInputMode('upload');
    const url = URL.createObjectURL(file);
    setUploadedVideoUrl(url);
    frameCountRef.current = 0;
  };

  const handleStartWebcam = async () => {
    try {
      stopWebcam();
      setInputMode('webcam');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 360 },
        audio: false,
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      alert(
        `Could not access camera (${err.message}). Using 1-click sample patient preset instead.`
      );
      setInputMode('preset');
    }
  };

  // Real-time MediaPipe 3D pose rendering loop
  useEffect(() => {
    let active = true;
    const startTime = performance.now();

    const renderLoop = (now) => {
      if (!active) return;
      const canvas = canvasRef.current;
      if (!canvas) {
        rafRef.current = requestAnimationFrame(renderLoop);
        return;
      }
      const ctx = canvas.getContext('2d');
      const width = canvas.width;
      const height = canvas.height;

      if (inputMode === 'preset') {
        const elapsedSec = (now - startTime) / 1000;
        const landmarks = getSyntheticPresetLandmarks(selectedPreset, elapsedSec);
        const liveMetrics = computeBiomechanicalMetrics(landmarks);
        drawPoseSkeletonOnCanvas(ctx, width, height, landmarks, liveMetrics, selectedPreset, true);

        frameCountRef.current += 1;
        if (frameCountRef.current % 15 === 0 && liveMetrics) {
          const peakLandmarks = getSyntheticPresetLandmarks(selectedPreset, 1.75);
          const peakMetrics = computeBiomechanicalMetrics(peakLandmarks);
          dispatch(
            setPoseAnalysisResult({
              selectedPreset,
              conditionKey: selectedPreset,
              measuredMetrics: {
                ...peakMetrics,
                liveInstantTrunkLean: liveMetrics.trunkLeanAngle,
                confidenceScore: 97,
                framesAnalyzed: frameCountRef.current,
              },
            })
          );
        }
      } else {
        const videoEl = videoRef.current;
        if (videoEl && videoEl.readyState >= 2) {
          let detectedLandmarks = null;
          if (landmarkerRef.current) {
            try {
              const result = landmarkerRef.current.detectForVideo(videoEl, performance.now());
              if (result?.landmarks?.length > 0) {
                detectedLandmarks = result.landmarks[0];
              }
            } catch (_e) {
              // Ignore duplicate timestamps
            }
          }

          if (detectedLandmarks) {
            const metrics = computeBiomechanicalMetrics(detectedLandmarks);
            const classified = classifyMovementStruggle(metrics);
            drawPoseSkeletonOnCanvas(
              ctx,
              width,
              height,
              detectedLandmarks,
              metrics,
              classified,
              false
            );

            frameCountRef.current += 1;
            if (frameCountRef.current % 10 === 0 && metrics) {
              dispatch(
                setPoseAnalysisResult({
                  conditionKey: classified,
                  measuredMetrics: {
                    ...metrics,
                    confidenceScore: 94,
                    framesAnalyzed: frameCountRef.current,
                  },
                })
              );
            }
          } else {
            ctx.clearRect(0, 0, width, height);
          }
        }
      }

      rafRef.current = requestAnimationFrame(renderLoop);
    };

    rafRef.current = requestAnimationFrame(renderLoop);
    return () => {
      active = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [inputMode, selectedPreset, dispatch]);

  const currentMeta =
    CONDITION_METADATA[conditionKey] || CONDITION_METADATA.lumbar_flexion_compensation;

  return (
    <div className="space-y-6">
      {/* Main 2-Column Clinical Assessment Studio */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* LEFT COLUMN (7 Cols): Clean Motion-Capture Viewport & Segmented Source Bar */}
        <div className="flex flex-col justify-between rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm lg:col-span-7">
          <div>
            {/* Top Controls Header: Segmented Preset Pills + Upload/Camera */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                  Step 1 • Biomechanical Motion Scan
                </span>
                <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                  Select a Movement Sample or Capture Live
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-500 hover:bg-white">
                  <Upload className="h-3.5 w-3.5 text-teal-600" />
                  Upload MP4
                  <input
                    type="file"
                    accept="video/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleStartWebcam}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    inputMode === 'webcam'
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-stone-200 bg-stone-50 text-slate-700 hover:border-teal-500 hover:bg-white'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Live Camera
                </button>
              </div>
            </div>

            {/* 1-Click Sample Patient Preset Segmented Bar */}
            <div className="mb-4 grid grid-cols-1 gap-2 rounded-2xl bg-stone-100/90 p-1.5 sm:grid-cols-3">
              {Object.values(SAMPLE_PATIENT_PRESETS).map((preset, idx) => {
                const isSelected = inputMode === 'preset' && selectedPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition ${
                      isSelected
                        ? 'bg-white text-slate-900 shadow-sm ring-1 ring-stone-200/80'
                        : 'text-slate-600 hover:bg-white/50 hover:text-slate-900'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-teal-700">
                        <Play className="h-2.5 w-2.5 fill-current" />
                        Sample {idx + 1}
                      </div>
                      <div className="mt-0.5 text-xs font-bold">
                        {preset.shortTitle.replace(' Preset', '')}
                      </div>
                    </div>
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        isSelected
                          ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                          : 'bg-stone-200/70 text-slate-600'
                      }`}
                    >
                      {preset.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* MediaPipe 3D Pose Viewport */}
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-800 bg-[#090D16] shadow-inner">
              <video
                ref={videoRef}
                src={inputMode === 'upload' ? uploadedVideoUrl : undefined}
                className={`h-full w-full object-contain ${
                  inputMode === 'preset' ? 'hidden' : 'block'
                }`}
                playsInline
                muted
                loop
                controls={inputMode === 'upload'}
                autoPlay
              />
              <canvas
                ref={canvasRef}
                width={720}
                height={405}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />

              {/* Subtle Top-Left Pill */}
              <div className="absolute left-3.5 top-3.5 flex items-center gap-2 rounded-full border border-white/10 bg-slate-900/80 px-3 py-1 text-xs text-slate-200 backdrop-blur-md">
                <span className="h-2 w-2 rounded-full bg-teal-400 animate-pulse" />
                <span className="font-medium">
                  {inputMode === 'preset'
                    ? SAMPLE_PATIENT_PRESETS[selectedPreset]?.movementName
                    : inputMode === 'webcam'
                    ? 'Live Camera Stream'
                    : 'Uploaded Patient Clip'}
                </span>
              </div>

              {/* Subtle Bottom-Right Status */}
              <div className="absolute bottom-3 right-3 rounded-full border border-white/10 bg-slate-900/75 px-2.5 py-1 font-mono text-[11px] text-slate-300 backdrop-blur-md">
                {landmarkerStatus === 'ready' ? 'MediaPipe 3D GPU' : '33-Point Pose Tracking'} •{' '}
                {measuredMetrics.confidenceScore}% conf
              </div>
            </div>
          </div>

          {/* Clean Joint Angle Metric Cards */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div
              className={`rounded-2xl border p-3.5 transition ${
                conditionKey === 'lumbar_flexion_compensation'
                  ? 'border-rose-200 bg-rose-50/50'
                  : 'border-stone-200/80 bg-stone-50/60'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Trunk Flexion</span>
                <span className="text-[11px] text-slate-400">Target &lt; 45°</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {measuredMetrics.trunkLeanAngle}°
                </span>
                {conditionKey === 'lumbar_flexion_compensation' && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                    Elevated Load
                  </span>
                )}
              </div>
            </div>

            <div
              className={`rounded-2xl border p-3.5 transition ${
                conditionKey === 'shoulder_impingement_pattern'
                  ? 'border-rose-200 bg-rose-50/50'
                  : 'border-stone-200/80 bg-stone-50/60'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Overhead Reach</span>
                <span className="text-[11px] text-slate-400">
                  Δ {measuredMetrics.elevationAsymmetry}° L/R
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {measuredMetrics.wristToShoulderElevation}°
                </span>
                {conditionKey === 'shoulder_impingement_pattern' && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                    Scapular Shrug
                  </span>
                )}
              </div>
            </div>

            <div
              className={`rounded-2xl border p-3.5 transition ${
                conditionKey === 'knee_valgus_pattern'
                  ? 'border-rose-200 bg-rose-50/50'
                  : 'border-stone-200/80 bg-stone-50/60'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Knee Alignment</span>
                <span className="text-[11px] text-slate-400">Target &lt; 5°</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {measuredMetrics.kneeValgusAngle}°
                </span>
                {conditionKey === 'knee_valgus_pattern' && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                    Medial Drift
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5 Cols): Patient-Friendly Movement Insight & Maya Session CTA */}
        <div className="flex flex-col justify-between rounded-3xl border border-stone-200/90 bg-white p-7 shadow-sm lg:col-span-5">
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-600/15">
                <Sparkles className="h-3.5 w-3.5" />
                {currentMeta.shortTag}
              </span>
              <span className="text-xs font-medium text-slate-400">Movement Finding</span>
            </div>

            <div>
              <h3 className="text-2xl font-bold tracking-tight text-slate-900">
                {currentMeta.label}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                {currentMeta.patientExplanation}
              </p>
            </div>

            {/* Clean Clinical Summary Card */}
            <div className="rounded-2xl border border-stone-200/80 bg-stone-50/80 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-500">
                  {currentMeta.primaryMetricLabel}
                </span>
                <span className="font-mono font-bold text-rose-700">
                  {conditionKey === 'lumbar_flexion_compensation' &&
                    `${measuredMetrics.trunkLeanAngle}° (Target ${currentMeta.normalRange})`}
                  {conditionKey === 'shoulder_impingement_pattern' &&
                    `${measuredMetrics.elevationAsymmetry}° Δ (Target ${currentMeta.normalRange})`}
                  {conditionKey === 'knee_valgus_pattern' &&
                    `${measuredMetrics.kneeValgusAngle}° (Target ${currentMeta.normalRange})`}
                </span>
              </div>
              <div className="border-t border-stone-200/80 pt-2.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-500">Recommended Focus</span>
                <span className="font-semibold text-teal-800">{currentMeta.clinicalFocus}</span>
              </div>
            </div>

            {/* Clean 3-Step Session Preview */}
            <div className="space-y-3 pt-1">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Your Guided Session with Maya Lin
              </div>

              <div className="space-y-2.5">
                <div className="flex items-start gap-3 rounded-2xl border border-stone-100 bg-stone-50/50 p-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                  <div className="text-xs leading-relaxed text-slate-600">
                    <strong className="text-slate-900">1. Personalized Check-In:</strong> Maya
                    reviews your movement scan on live video and asks 3 gentle one-by-one questions.
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-2xl border border-stone-100 bg-stone-50/50 p-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                  <div className="text-xs leading-relaxed text-slate-600">
                    <strong className="text-slate-900">2. Safety First Screening:</strong> Rules out
                    red-flag nerve or acute injury symptoms before any movement begins.
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-2xl border border-stone-100 bg-stone-50/50 p-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                  <div className="text-xs leading-relaxed text-slate-600">
                    <strong className="text-slate-900">3. Real-Time Exercise Coaching:</strong>{' '}
                    Launches{' '}
                    <span className="font-semibold text-teal-700">
                      {currentMeta.recommendedNames.join(' or ')}
                    </span>{' '}
                    and coaches your alignment at every key video timestamp.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={isConnecting}
            onClick={() => onStartConsultation(false)}
            className="mt-6 flex w-full items-center justify-between rounded-2xl bg-teal-600 px-6 py-4 text-base font-bold text-white shadow-md shadow-teal-600/15 transition hover:bg-teal-700 disabled:opacity-50"
          >
            <span>
              {isConnecting ? 'Connecting to Maya Lin...' : 'Start Live Session with Maya'}
            </span>
            <ArrowRight className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
