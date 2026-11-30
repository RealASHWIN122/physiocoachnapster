#!/usr/bin/env python3
"""
Generates browser-compatible H.264 MP4 sample exercise videos in `frontend/public/videos/`
(`bird_dog.mp4`, `cat_cow.mp4`, `wall_angels.mp4`) with clear animated biomechanical
skeleton diagrams and timestamp overlays so the HTML5 <video> player and `scripts/annotate_videos.py`
work immediately out of the box without external media dependencies.
"""

import math
import subprocess
import tempfile
from pathlib import Path
import cv2
import numpy as np


EXERCISES = {
    "bird_dog": {
        "title": "Quadruped Bird-Dog",
        "subtitle": "Core Bracing & Contralateral Reach (Lumbar Stabilization)",
        "accent": (56, 189, 248),  # BGR sky-blue/gold
    },
    "cat_cow": {
        "title": "Segmental Cat-Cow Mobilization",
        "subtitle": "Gentle Spinal Flexion & Extension Decompression",
        "accent": (167, 243, 108),  # BGR emerald
    },
    "wall_angels": {
        "title": "Scapular Wall Angels",
        "subtitle": "Lower Trapezius Activation & Overhead Scapular Control",
        "accent": (244, 144, 180),  # BGR violet-pink
    },
}


def draw_exercise_frame(ex_id: str, meta: dict, t: float, width: int = 800, height: int = 450):
    """Renders a single frame of an animated biomechanical guide video."""
    frame = np.zeros((height, width, 3), dtype=np.uint8)
    frame[:] = (26, 22, 18)  # Deep slate background

    # Subtle grid
    for x in range(0, width, 40):
        cv2.line(frame, (x, 0), (x, height), (38, 34, 28), 1)
    for y in range(0, height, 40):
        cv2.line(frame, (0, y), (width, y), (38, 34, 28), 1)

    # Header bar
    cv2.rectangle(frame, (0, 0), (width, 68), (36, 30, 24), -1)
    cv2.putText(
        frame,
        meta["title"],
        (24, 32),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.75,
        (245, 245, 245),
        2,
        cv2.LINE_AA,
    )
    cv2.putText(
        frame,
        meta["subtitle"],
        (24, 55),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.48,
        meta["accent"],
        1,
        cv2.LINE_AA,
    )

    # Timestamp badge
    cv2.rectangle(frame, (width - 150, 14), (width - 20, 54), (50, 44, 36), -1)
    cv2.putText(
        frame,
        f"T = {t:04.1f}s",
        (width - 135, 40),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.6,
        (120, 230, 180),
        2,
        cv2.LINE_AA,
    )

    # Mat / floor line
    floor_y = 355
    cv2.line(frame, (100, floor_y), (width - 100, floor_y), (90, 82, 72), 3)

    phase = math.sin((t / 10.0) * 2 * math.pi)
    ext = 0.5 * (1.0 - math.cos((t / 5.0) * math.pi))  # 0..1 smooth cycle every 5s

    pts = {}
    if ex_id == "bird_dog":
        # Quadruped pose facing right
        hip = (330, 235)
        shoulder = (470, 235)
        head = (525, 210)
        # Support limbs
        l_knee = (330, floor_y)
        l_ankle = (275, floor_y)
        l_wrist = (470, floor_y)
        # Extending right arm & left leg
        r_wrist = (int(470 + 135 * ext), int(235 + 115 * (1.0 - ext)))
        r_knee = (int(330 - 95 * ext), int(235 + 115 * (1.0 - ext)))
        r_ankle = (int(275 - 140 * ext), int(235 + 115 * (1.0 - ext)))

        bones = [
            (hip, shoulder),
            (shoulder, head),
            (hip, l_knee),
            (l_knee, l_ankle),
            (shoulder, l_wrist),
            (shoulder, r_wrist),
            (hip, r_knee),
            (r_knee, r_ankle),
        ]
        pts = {
            "Hip (Neutral 180 deg)": hip,
            "Shoulder": shoulder,
            "Active Reach": r_wrist,
            "Heel Drive": r_ankle,
        }

    elif ex_id == "cat_cow":
        # Quadruped pose with spinal flexion/extension curve
        hip = (310, 240)
        mid_spine = (400, int(235 - 48 * phase))
        shoulder = (490, 240)
        head = (540, int(225 + 25 * phase))
        knee = (310, floor_y)
        ankle = (255, floor_y)
        wrist = (490, floor_y)

        bones = [
            (hip, mid_spine),
            (mid_spine, shoulder),
            (shoulder, head),
            (hip, knee),
            (knee, ankle),
            (shoulder, wrist),
        ]
        pts = {
            "Pelvic Tilt": hip,
            "Thoracic Apex": mid_spine,
            "Scapula": shoulder,
        }

    else:  # wall_angels
        # Standing front view against wall
        hip_c = (400, 290)
        shoulder_c = (400, 185)
        head = (400, 130)
        l_sh = (350, 185)
        r_sh = (450, 185)
        angle_offset = int(55 * ext)
        l_el = (300, 195 - int(25 * ext))
        r_el = (500, 195 - int(25 * ext))
        l_wr = (295, 145 - angle_offset)
        r_wr = (505, 145 - angle_offset)
        l_foot = (365, floor_y)
        r_foot = (435, floor_y)

        bones = [
            (hip_c, shoulder_c),
            (shoulder_c, head),
            (l_sh, r_sh),
            (l_sh, l_el),
            (l_el, l_wr),
            (r_sh, r_el),
            (r_el, r_wr),
            (hip_c, l_foot),
            (hip_c, r_foot),
        ]
        pts = {
            "Left Wrist (Wall Contact)": l_wr,
            "Right Wrist": r_wr,
            "Ribcage Anchor": shoulder_c,
        }

    # Draw bones
    for p1, p2 in bones:
        cv2.line(frame, p1, p2, meta["accent"], 5, cv2.LINE_AA)

    # Draw joints & labels
    for p1, p2 in bones:
        cv2.circle(frame, p1, 7, (255, 255, 255), -1, cv2.LINE_AA)
        cv2.circle(frame, p2, 7, (255, 255, 255), -1, cv2.LINE_AA)

    for label, pt in pts.items():
        cv2.putText(
            frame,
            label,
            (pt[0] - 30, pt[1] - 14),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.42,
            (220, 235, 245),
            1,
            cv2.LINE_AA,
        )

    # Footer cue indicator
    cue_slot = int(t // 2) * 2
    cv2.rectangle(frame, (20, height - 52), (width - 20, height - 12), (38, 33, 28), -1)
    cv2.putText(
        frame,
        f"VLM Sync Active | Cue Checkpoint: {cue_slot}.0s | Maintain Controlled Breathing",
        (36, height - 27),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.5,
        (210, 225, 230),
        1,
        cv2.LINE_AA,
    )
    return frame


def generate_videos(out_dir: Path, duration_sec: int = 10, fps: int = 24):
    out_dir.mkdir(parents=True, exist_ok=True)
    for ex_id, meta in EXERCISES.items():
        final_mp4 = out_dir / f"{ex_id}.mp4"
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
            raw_path = Path(tmp.name)

        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(str(raw_path), fourcc, fps, (800, 450))
        total_frames = duration_sec * fps
        for idx in range(total_frames):
            t = idx / float(fps)
            frame = draw_exercise_frame(ex_id, meta, t)
            writer.write(frame)
        writer.release()

        # Transcode to browser-native H.264 (yuv420p) with ffmpeg
        try:
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    str(raw_path),
                    "-c:v",
                    "libx264",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                    str(final_mp4),
                ],
                check=True,
            )
            raw_path.unlink(missing_ok=True)
        except Exception:
            raw_path.replace(final_mp4)

        print(f"Generated sample exercise video: {final_mp4}")


if __name__ == "__main__":
    target_dir = Path(__file__).resolve().parent.parent / "frontend" / "public" / "videos"
    generate_videos(target_dir)
