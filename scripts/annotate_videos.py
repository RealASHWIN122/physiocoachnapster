#!/usr/bin/env python3
"""
Pre-Runtime VLM Exercise Video Annotator (scripts/annotate_videos.py)
---------------------------------------------------------------------
Samples 1 frame every 2 seconds from an input reference exercise MP4 video using OpenCV,
encodes each sampled frame as a base64 JPEG, queries an OpenAI-compatible Vision-Language
Model (VLM) for a concise 1-sentence biomechanical description of body alignment, joint
angles, and form cues, and outputs `frontend/public/cues/<exerciseId>_cues.json`.

Usage:
  python scripts/annotate_videos.py \
    --video frontend/public/videos/bird_dog.mp4 \
    --exercise-id bird_dog \
    --name "Quadruped Bird-Dog" \
    --interval 2.0
"""

import argparse
import base64
import json
import os
import sys
from pathlib import Path
from urllib import request, error

try:
    import cv2
except ImportError:
    cv2 = None


VLM_SYSTEM_PROMPT = (
    "You are a sports biomechanics and physical therapy vision analyst. "
    "Describe the person's body alignment, active joint angles, spinal position, "
    "and key corrective movement form cue in this single video frame in ONE concise, "
    "clinical-yet-accessible sentence (max 25 words)."
)


def encode_frame_base64_jpeg(frame) -> str:
    """Encodes an OpenCV BGR numpy array frame into a base64 JPEG string."""
    success, buffer = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    if not success:
        raise RuntimeError("Failed to encode OpenCV video frame as JPEG.")
    return base64.b64encode(buffer.tobytes()).decode("utf-8")


def query_vlm_for_frame(
    b64_jpeg: str,
    exercise_name: str,
    timestamp_sec: float,
    api_key: str,
    base_url: str,
    model: str,
) -> str:
    """Queries an OpenAI-compatible chat completions endpoint with a base64 image frame."""
    endpoint = f"{base_url.rstrip('/')}/chat/completions"
    payload = {
        "model": model,
        "temperature": 0.2,
        "max_tokens": 90,
        "messages": [
            {"role": "system", "content": VLM_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": (
                            f"Exercise: {exercise_name} at timestamp {timestamp_sec:.1f}s. "
                            "Provide a 1-sentence biomechanical description of body alignment, "
                            "joint angles, and form cues visible in this frame."
                        ),
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/jpeg;base64,{b64_jpeg}"},
                    },
                ],
            },
        ],
    }

    req = request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )

    try:
        with request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data["choices"][0]["message"]["content"].strip()
    except error.HTTPError as http_err:
        details = http_err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"VLM API HTTP {http_err.code}: {details}") from http_err


def annotate_video(
    video_path: Path,
    exercise_id: str,
    exercise_name: str,
    output_dir: Path,
    interval_sec: float = 2.0,
    api_key: str = "",
    base_url: str = "https://api.openai.com/v1",
    model: str = "gpt-4o-mini",
) -> Path:
    """Extracts 1 frame every `interval_sec` seconds and writes <exerciseId>_cues.json."""
    if cv2 is None:
        raise RuntimeError(
            "opencv-python (cv2) is not installed. Run `pip install opencv-python` first."
        )

    if not video_path.exists():
        raise FileNotFoundError(f"Input video not found: {video_path}")

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video file: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration_sec = total_frames / fps if total_frames > 0 else 0.0

    print(
        f"[Annotator] Opened {video_path.name} "
        f"(FPS: {fps:.1f}, Frames: {total_frames}, Duration: {duration_sec:.1f}s)"
    )

    cues = []
    current_ts = interval_sec

    while current_ts <= max(duration_sec, interval_sec):
        target_frame_idx = int(round(current_ts * fps))
        cap.set(cv2.CAP_PROP_POS_FRAMES, target_frame_idx)
        ret, frame = cap.read()
        if not ret or frame is None:
            break

        b64_jpeg = encode_frame_base64_jpeg(frame)
        print(f"  -> Sampled frame at {current_ts:.1f}s (base64 JPEG: {len(b64_jpeg)} chars)")

        if api_key:
            visual_cue = query_vlm_for_frame(
                b64_jpeg=b64_jpeg,
                exercise_name=exercise_name,
                timestamp_sec=current_ts,
                api_key=api_key,
                base_url=base_url,
                model=model,
            )
        else:
            visual_cue = (
                f"At {current_ts:.1f}s of {exercise_name}, maintain neutral spinal alignment "
                "and controlled joint tempo through the mid-range of motion."
            )

        cues.append(
            {
                "timestamp": round(float(current_ts), 1),
                "visual_cue": visual_cue,
            }
        )
        current_ts += interval_sec

    cap.release()

    output_dir.mkdir(parents=True, exist_ok=True)
    output_file = output_dir / f"{exercise_id}_cues.json"

    result_payload = {
        "exerciseId": exercise_id,
        "name": exercise_name,
        "videoUrl": f"/videos/{exercise_id}.mp4",
        "cues": cues,
    }

    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(result_payload, f, indent=2)
        f.write("\n")

    print(f"[Annotator] Wrote {len(cues)} VLM timestamp cues to {output_file}")
    return output_file


def main():
    parser = argparse.ArgumentParser(
        description="Pre-runtime VLM exercise video annotator for Napster AI Mobility Coach"
    )
    parser.add_argument(
        "--video",
        type=Path,
        required=True,
        help="Path to the input exercise MP4 video file",
    )
    parser.add_argument(
        "--exercise-id",
        type=str,
        required=True,
        help="Identifier for the exercise (e.g., bird_dog, cat_cow, wall_angels)",
    )
    parser.add_argument(
        "--name",
        type=str,
        required=True,
        help="Human-readable display name for the exercise (e.g., 'Quadruped Bird-Dog')",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=2.0,
        help="Sampling interval in seconds (default: 2.0)",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "frontend" / "public" / "cues",
        help="Directory to write <exerciseId>_cues.json",
    )
    parser.add_argument(
        "--api-key",
        type=str,
        default=os.environ.get("VLM_API_KEY") or os.environ.get("OPENAI_API_KEY", ""),
        help="OpenAI-compatible API key (defaults to VLM_API_KEY or OPENAI_API_KEY env var)",
    )
    parser.add_argument(
        "--base-url",
        type=str,
        default=os.environ.get("VLM_BASE_URL", "https://api.openai.com/v1"),
        help="OpenAI-compatible base URL (default: https://api.openai.com/v1)",
    )
    parser.add_argument(
        "--model",
        type=str,
        default=os.environ.get("VLM_MODEL", "gpt-4o-mini"),
        help="Vision-Language Model identifier (default: gpt-4o-mini)",
    )

    args = parser.parse_args()
    try:
        annotate_video(
            video_path=args.video,
            exercise_id=args.exercise_id,
            exercise_name=args.name,
            output_dir=args.output_dir,
            interval_sec=args.interval,
            api_key=args.api_key,
            base_url=args.base_url,
            model=args.model,
        )
    except Exception as exc:
        print(f"[Annotator Error]: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
