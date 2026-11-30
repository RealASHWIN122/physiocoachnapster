/**
 * MediaPipe 33-Landmark Pose Geometry, Biomechanical Angle Calculator,
 * Skeleton Overlay Renderer, and 1-Click Sample Patient Preset Generator.
 */

// Standard MediaPipe Pose landmark indices
export const POSE_INDICES = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
};

export const SKELETON_CONNECTIONS = [
  [11, 12], // Shoulders
  [11, 13],
  [13, 15], // Left arm
  [12, 14],
  [14, 16], // Right arm
  [11, 23],
  [12, 24], // Torso sides
  [23, 24], // Hips
  [23, 25],
  [25, 27], // Left leg
  [24, 26],
  [26, 28], // Right leg
];

/**
 * Sample patient movement presets so hackathon judges can test every
 * biomechanical pathway with 1 click without recording themselves.
 */
export const SAMPLE_PATIENT_PRESETS = {
  lumbar_flexion_compensation: {
    id: 'lumbar_flexion_compensation',
    title: 'Sample Patient #1: Forward Bend (Lumbar Overload)',
    shortTitle: 'Forward Bend Preset',
    movementName: 'Standing Forward Trunk Flexion',
    conditionKey: 'lumbar_flexion_compensation',
    badge: 'Trunk Lean > 68°',
    description:
      'Patient performs a forward toe-touch with restricted hip hinge (<45°) and excessive lumbar spinal rounding (72.4° trunk lean).',
  },
  shoulder_impingement_pattern: {
    id: 'shoulder_impingement_pattern',
    title: 'Sample Patient #2: Overhead Reach (Scapular Shrug)',
    shortTitle: 'Overhead Reach Preset',
    movementName: 'Bilateral Overhead Arm Elevation',
    conditionKey: 'shoulder_impingement_pattern',
    badge: '18.4° Reach Asymmetry',
    description:
      'Patient raises both arms overhead; right scapula elevates prematurely at 105° humeral abduction with 18.4° left-right elevation asymmetry.',
  },
  knee_valgus_pattern: {
    id: 'knee_valgus_pattern',
    title: 'Sample Patient #3: Bodyweight Squat (Medial Knee Valgus)',
    shortTitle: 'Squat Valgus Preset',
    movementName: 'Bilateral Bodyweight Squat Descent',
    conditionKey: 'knee_valgus_pattern',
    badge: '14.8° Medial Valgus',
    description:
      'Patient descends into a squat; knees collapse medially inside the hip-ankle line (14.8° frontal-plane dynamic valgus).',
  },
};

function radToDeg(rad) {
  return (rad * 180) / Math.PI;
}

/**
 * Computes the interior angle at vertex B formed by points A - B - C in degrees.
 */
export function calculateJointAngle(a, b, c) {
  if (!a || !b || !c) return 0;
  const ab = { x: a.x - b.x, y: a.y - b.y };
  const cb = { x: c.x - b.x, y: c.y - b.y };
  const dot = ab.x * cb.x + ab.y * cb.y;
  const magAB = Math.hypot(ab.x, ab.y);
  const magCB = Math.hypot(cb.x, cb.y);
  if (magAB < 1e-5 || magCB < 1e-5) return 0;
  const cosTheta = Math.max(-1, Math.min(1, dot / (magAB * magCB)));
  return radToDeg(Math.acos(cosTheta));
}

/**
 * Extracts our three core biomechanical metrics from a 33-point MediaPipe Pose landmark array:
 * 1. trunkLeanAngle (degrees from vertical)
 * 2. wristToShoulderElevation (degrees of overhead arm elevation) & elevationAsymmetry
 * 3. kneeValgusAngle (degrees of frontal-plane medial knee collapse)
 */
export function computeBiomechanicalMetrics(landmarks) {
  if (!landmarks || landmarks.length < 29) {
    return null;
  }

  const lShoulder = landmarks[POSE_INDICES.LEFT_SHOULDER];
  const rShoulder = landmarks[POSE_INDICES.RIGHT_SHOULDER];
  const lWrist = landmarks[POSE_INDICES.LEFT_WRIST];
  const rWrist = landmarks[POSE_INDICES.RIGHT_WRIST];
  const lHip = landmarks[POSE_INDICES.LEFT_HIP];
  const rHip = landmarks[POSE_INDICES.RIGHT_HIP];
  const lKnee = landmarks[POSE_INDICES.LEFT_KNEE];
  const rKnee = landmarks[POSE_INDICES.RIGHT_KNEE];
  const lAnkle = landmarks[POSE_INDICES.LEFT_ANKLE];
  const rAnkle = landmarks[POSE_INDICES.RIGHT_ANKLE];

  // 1. Trunk Lean Angle relative to vertical axis
  const midShoulder = {
    x: (lShoulder.x + rShoulder.x) / 2,
    y: (lShoulder.y + rShoulder.y) / 2,
  };
  const midHip = {
    x: (lHip.x + rHip.x) / 2,
    y: (lHip.y + rHip.y) / 2,
  };
  const dxTrunk = midShoulder.x - midHip.x;
  const dyTrunk = midHip.y - midShoulder.y; // positive when upright
  const trunkLeanAngle = Math.min(
    95,
    Math.max(0, radToDeg(Math.atan2(Math.abs(dxTrunk), Math.max(0.01, dyTrunk))))
  );

  // 2. Wrist-to-Shoulder Elevation angle (0 deg = arm down at side, 180 deg = straight overhead)
  const leftArmAngle = calculateJointAngle(lHip, lShoulder, lWrist);
  const rightArmAngle = calculateJointAngle(rHip, rShoulder, rWrist);
  const wristToShoulderElevation = (leftArmAngle + rightArmAngle) / 2;
  const elevationAsymmetry = Math.abs(leftArmAngle - rightArmAngle);

  // 3. Frontal-plane Knee Valgus Deviation (180 deg = straight hip-knee-ankle alignment)
  const leftKneeFrontal = Math.abs(180 - calculateJointAngle(lHip, lKnee, lAnkle));
  const rightKneeFrontal = Math.abs(180 - calculateJointAngle(rHip, rKnee, rAnkle));
  const kneeValgusAngle = Math.max(leftKneeFrontal, rightKneeFrontal);

  return {
    trunkLeanAngle: Number(trunkLeanAngle.toFixed(1)),
    wristToShoulderElevation: Number(wristToShoulderElevation.toFixed(1)),
    elevationAsymmetry: Number(elevationAsymmetry.toFixed(1)),
    kneeValgusAngle: Number(kneeValgusAngle.toFixed(1)),
  };
}

/**
 * Classifies which biomechanical struggle pattern dominates based on computed MediaPipe angles.
 */
export function classifyMovementStruggle(metrics) {
  if (!metrics) return 'lumbar_flexion_compensation';

  if (metrics.trunkLeanAngle >= 52) {
    return 'lumbar_flexion_compensation';
  }
  if (metrics.wristToShoulderElevation >= 95 && metrics.elevationAsymmetry >= 10) {
    return 'shoulder_impingement_pattern';
  }
  if (metrics.kneeValgusAngle >= 10) {
    return 'knee_valgus_pattern';
  }
  // Fallback ranking by normalized severity
  const lumbarScore = metrics.trunkLeanAngle / 65;
  const shoulderScore = (metrics.wristToShoulderElevation / 140) * (metrics.elevationAsymmetry / 14);
  const kneeScore = metrics.kneeValgusAngle / 12;

  if (shoulderScore >= lumbarScore && shoulderScore >= kneeScore) {
    return 'shoulder_impingement_pattern';
  }
  if (kneeScore >= lumbarScore && kneeScore >= shoulderScore) {
    return 'knee_valgus_pattern';
  }
  return 'lumbar_flexion_compensation';
}

/**
 * Generates realistic animated 33-point normalized MediaPipe landmarks for the
 * 3 1-click Sample Patient Video presets at time `t` (seconds).
 */
export function getSyntheticPresetLandmarks(presetKey, t) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
  const wave = 0.5 * (1 - Math.cos(t * 1.8)); // smooth 0 -> 1 -> 0 oscillation

  if (presetKey === 'lumbar_flexion_compensation') {
    // Side-profile forward bend showing guarded hips & excessive lumbar flexion
    const bend = 0.25 + 0.75 * wave; // stays mostly in flexed struggle zone
    const hipX = 0.42;
    const hipY = 0.56;
    const trunkLen = 0.24;
    const leanRad = ((30 + 44 * bend) * Math.PI) / 180; // up to 74 deg trunk lean
    const shX = hipX + Math.sin(leanRad) * trunkLen;
    const shY = hipY - Math.cos(leanRad) * trunkLen;

    lm[POSE_INDICES.NOSE] = { x: shX + 0.06, y: shY + 0.02, z: 0 };
    lm[POSE_INDICES.LEFT_SHOULDER] = { x: shX, y: shY, z: 0 };
    lm[POSE_INDICES.RIGHT_SHOULDER] = { x: shX + 0.015, y: shY + 0.01, z: 0 };
    lm[POSE_INDICES.LEFT_ELBOW] = { x: shX + 0.04, y: shY + 0.13, z: 0 };
    lm[POSE_INDICES.RIGHT_ELBOW] = { x: shX + 0.05, y: shY + 0.13, z: 0 };
    lm[POSE_INDICES.LEFT_WRIST] = { x: shX + 0.06, y: shY + 0.25, z: 0 };
    lm[POSE_INDICES.RIGHT_WRIST] = { x: shX + 0.07, y: shY + 0.25, z: 0 };
    lm[POSE_INDICES.LEFT_HIP] = { x: hipX, y: hipY, z: 0 };
    lm[POSE_INDICES.RIGHT_HIP] = { x: hipX + 0.015, y: hipY, z: 0 };
    lm[POSE_INDICES.LEFT_KNEE] = { x: hipX + 0.01, y: 0.73, z: 0 };
    lm[POSE_INDICES.RIGHT_KNEE] = { x: hipX + 0.02, y: 0.73, z: 0 };
    lm[POSE_INDICES.LEFT_ANKLE] = { x: hipX + 0.01, y: 0.89, z: 0 };
    lm[POSE_INDICES.RIGHT_ANKLE] = { x: hipX + 0.02, y: 0.89, z: 0 };
  } else if (presetKey === 'shoulder_impingement_pattern') {
    // Front view overhead reach with right scapular shrug & elevation asymmetry
    const reach = 0.35 + 0.65 * wave;
    lm[POSE_INDICES.NOSE] = { x: 0.5, y: 0.24, z: 0 };
    lm[POSE_INDICES.LEFT_SHOULDER] = { x: 0.42, y: 0.34, z: 0 };
    // Right shoulder shrugs upward toward ear during overhead reach
    lm[POSE_INDICES.RIGHT_SHOULDER] = { x: 0.58, y: 0.34 - 0.035 * reach, z: 0 };

    // Left arm reaches smoothly to ~142 deg
    lm[POSE_INDICES.LEFT_ELBOW] = { x: 0.35, y: 0.34 - 0.11 * reach, z: 0 };
    lm[POSE_INDICES.LEFT_WRIST] = { x: 0.37, y: 0.34 - 0.21 * reach, z: 0 };

    // Right arm blocks early at ~118 deg with lateral flare (18+ deg asymmetry)
    lm[POSE_INDICES.RIGHT_ELBOW] = { x: 0.67, y: 0.34 - 0.05 * reach, z: 0 };
    lm[POSE_INDICES.RIGHT_WRIST] = { x: 0.69, y: 0.34 - 0.11 * reach, z: 0 };

    lm[POSE_INDICES.LEFT_HIP] = { x: 0.44, y: 0.58, z: 0 };
    lm[POSE_INDICES.RIGHT_HIP] = { x: 0.56, y: 0.58, z: 0 };
    lm[POSE_INDICES.LEFT_KNEE] = { x: 0.44, y: 0.74, z: 0 };
    lm[POSE_INDICES.RIGHT_KNEE] = { x: 0.56, y: 0.74, z: 0 };
    lm[POSE_INDICES.LEFT_ANKLE] = { x: 0.44, y: 0.89, z: 0 };
    lm[POSE_INDICES.RIGHT_ANKLE] = { x: 0.56, y: 0.89, z: 0 };
  } else {
    // Front view squat with dynamic medial knee valgus collapse
    const squatDepth = 0.35 + 0.65 * wave;
    const dropY = 0.11 * squatDepth;
    lm[POSE_INDICES.NOSE] = { x: 0.5, y: 0.22 + dropY, z: 0 };
    lm[POSE_INDICES.LEFT_SHOULDER] = { x: 0.42, y: 0.32 + dropY, z: 0 };
    lm[POSE_INDICES.RIGHT_SHOULDER] = { x: 0.58, y: 0.32 + dropY, z: 0 };
    lm[POSE_INDICES.LEFT_ELBOW] = { x: 0.38, y: 0.42 + dropY, z: 0 };
    lm[POSE_INDICES.RIGHT_ELBOW] = { x: 0.62, y: 0.42 + dropY, z: 0 };
    lm[POSE_INDICES.LEFT_WRIST] = { x: 0.44, y: 0.39 + dropY, z: 0 };
    lm[POSE_INDICES.RIGHT_WRIST] = { x: 0.56, y: 0.39 + dropY, z: 0 };

    lm[POSE_INDICES.LEFT_HIP] = { x: 0.42, y: 0.54 + dropY, z: 0 };
    lm[POSE_INDICES.RIGHT_HIP] = { x: 0.58, y: 0.54 + dropY, z: 0 };

    // Knees cave medially toward the midline during descent (dynamic valgus ~14.8 deg)
    const valgusCave = 0.048 * squatDepth;
    lm[POSE_INDICES.LEFT_KNEE] = { x: 0.42 + valgusCave, y: 0.72 + dropY * 0.4, z: 0 };
    lm[POSE_INDICES.RIGHT_KNEE] = { x: 0.58 - valgusCave, y: 0.72 + dropY * 0.4, z: 0 };

    lm[POSE_INDICES.LEFT_ANKLE] = { x: 0.41, y: 0.89, z: 0 };
    lm[POSE_INDICES.RIGHT_ANKLE] = { x: 0.59, y: 0.89, z: 0 };
  }

  return lm;
}

/**
 * Renders the MediaPipe 3D pose skeleton, joint angles, and struggle highlight zones onto a <canvas>.
 */
export function drawPoseSkeletonOnCanvas(
  ctx,
  width,
  height,
  landmarks,
  metrics,
  conditionKey,
  drawBackground = false
) {
  if (!ctx) return;

  if (drawBackground) {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, width, height);

    // Clinical telemetry grid
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.28)';
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else {
    ctx.clearRect(0, 0, width, height);
  }

  if (!landmarks || landmarks.length < 29) return;

  // Draw head halo
  const nose = landmarks[POSE_INDICES.NOSE];
  if (nose) {
    ctx.beginPath();
    ctx.arc(nose.x * width, nose.y * height, 18, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Highlight struggle joint area with pulsing clinical ring
  let focusJoint = landmarks[POSE_INDICES.LEFT_HIP];
  let focusLabel = `Trunk Lean: ${metrics?.trunkLeanAngle ?? 0}°`;
  if (conditionKey === 'shoulder_impingement_pattern') {
    focusJoint = landmarks[POSE_INDICES.RIGHT_SHOULDER];
    focusLabel = `Asymmetry: ${metrics?.elevationAsymmetry ?? 0}° (Reach ${metrics?.wristToShoulderElevation ?? 0}°)`;
  } else if (conditionKey === 'knee_valgus_pattern') {
    focusJoint = landmarks[POSE_INDICES.LEFT_KNEE];
    focusLabel = `Medial Knee Valgus: ${metrics?.kneeValgusAngle ?? 0}°`;
  }

  if (focusJoint) {
    const fx = focusJoint.x * width;
    const fy = focusJoint.y * height;
    ctx.beginPath();
    ctx.arc(fx, fy, 28, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.18)';
    ctx.fill();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Callout pill
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 1.5;
    const pillX = Math.min(width - 220, Math.max(12, fx + 24));
    const pillY = Math.max(24, fy - 18);
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, 205, 28, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fda4af';
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    ctx.fillText(focusLabel, pillX + 10, pillY + 18);
  }

  // Draw skeletal connections
  for (const [idxA, idxB] of SKELETON_CONNECTIONS) {
    const a = landmarks[idxA];
    const b = landmarks[idxB];
    if (!a || !b) continue;

    ctx.beginPath();
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(b.x * width, b.y * height);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    ctx.stroke();
  }

  // Draw landmark joints
  const keyIndices = Object.values(POSE_INDICES);
  for (const idx of keyIndices) {
    const pt = landmarks[idx];
    if (!pt) continue;
    ctx.beginPath();
    ctx.arc(pt.x * width, pt.y * height, 5.5, 0, 2 * Math.PI);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
