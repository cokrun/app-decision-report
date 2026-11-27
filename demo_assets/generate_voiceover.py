# demo_assets/generate_voiceover.py
"""
Studio English Voiceover, Synchronized SRT Subtitle, and Scene Timing Generator
for App Decision Report (Codegeist 2026).

Synthesizes executive narration using `edge-tts` (`en-US-AndrewNeural`), probes exact
segment durations via `ffprobe`, pads natural breath/transition silences so each scene
aligns cleanly with the 5 walkthrough scenes (~3m 25s total), and writes:
  - demo_assets/voiceover_en.mp3
  - demo_assets/captions_en.srt
  - demo_assets/scene_timings.json
"""

from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import List

import edge_tts

VOICE_NAME = "en-US-AndrewNeural"
VOICE_RATE = "-4%"
VOICE_PITCH = "+0Hz"

BASE_DIR = Path(__file__).resolve().parent
CHUNKS_DIR = BASE_DIR / ".tmp_chunks"
OUTPUT_MP3 = BASE_DIR / "voiceover_en.mp3"
OUTPUT_SRT = BASE_DIR / "captions_en.srt"
OUTPUT_TIMINGS = BASE_DIR / "scene_timings.json"


@dataclass(frozen=True)
class SceneSpec:
    scene_id: str
    title: str
    target_duration_sec: float
    segments: List[str]


SCENES: List[SceneSpec] = [
    SceneSpec(
        scene_id="scene_1_context",
        title="Scene 1: Scatter-Context Reality in Jira & Confluence",
        target_duration_sec=25.0,
        segments=[
            "Every week, software and AI teams make high-stakes release decisions across disconnected tools.",
            "Here on our live Jira board for App Decision Pilot, critical issues ADP-1 and ADP-2 remain open — flagging an unresolved production blocker and an active security vulnerability.",
            "Yet over in Confluence, the release readiness page optimistically claims the system is production ready, security verified, and clear of blockers.",
        ],
    ),
    SceneSpec(
        scene_id="scene_2_verdict_scorecard",
        title="Scene 2: Deterministic Governance Audit & Overrule Interlock",
        target_duration_sec=50.0,
        segments=[
            "To close this gap without tedious manual questionnaires, we built App Decision Report natively on Atlassian Forge.",
            "From the Governance Inspection Context bar, we select our live Jira project ADP, link the App Decision Docs Confluence space, and choose a hundred-percent weighted governance rubric.",
            "When we click Run Deterministic Governance Audit, the engine inspects live Jira REST API v3 issues and Confluence v2 storage pages under the user's exact permissions, with zero external data egress and zero paid LLM token cost.",
            "Even if partial documentation exists, our Deterministic Overrule Interlock immediately detects the open hard-blockers and locks the overall verdict to BLOCKED BY EVIDENCE.",
            "Below the banner, the Evidence Scorecard breaks down every pillar's exact evidence ratio, weighted points, and clickable links to real Jira tickets and Confluence pages.",
        ],
    ),
    SceneSpec(
        scene_id="scene_3_contradictions_advisory_remediation",
        title="Scene 3: Contradictions, Multi-Persona Advisory & Human-in-the-Loop Remediation",
        target_duration_sec=45.0,
        segments=[
            "Switching to the Contradictions tab, App Decision Report pinpoints exact conflicts between written Confluence claims and live Jira reality — quoting the Confluence excerpt right next to the contradicting Jira keys.",
            "Next, the Multi-Persona Advisory tab synthesizes actionable guidance from three specialized lenses: System Architect, Risk and Safety Officer, and Product Business Advisor.",
            "To turn findings into accountable action, the Remediation Loop tab dynamically fetches valid Jira issue types and enforces strict Human-in-the-Loop approval.",
            "Remediation tickets are never spammed silently — and once approved, tracked ADR remediation tasks are automatically isolated so they never self-referentially inflate product blocker counts.",
        ],
    ),
    SceneSpec(
        scene_id="scene_4_builder_history_rovo",
        title="Scene 4: Custom Rubric Builder, Longitudinal History & Rovo Agent",
        target_duration_sec=45.0,
        segments=[
            "Governance is never one-size-fits-all. With the Custom Framework Builder, engineering and AI risk leads can define tailored criteria stored in Forge Key-Value Storage, enforcing a strict mathematical invariant that weights total exactly one hundred percent.",
            "In the Audit History tab, teams track longitudinal progress by comparing their initial Baseline snapshot against the Current audit score.",
            "And directly inside Ask Rovo, reviewers can summon the App Decision Report Advisor agent.",
            "Before answering, the Rovo agent invokes our deterministic audit actions, respects the BLOCKED BY EVIDENCE overrule without hallucinating approval, and delivers an evidence-grounded No-go verdict for production.",
        ],
    ),
    SceneSpec(
        scene_id="scene_5_shift_left_mcp",
        title="Scene 5: Shift-Left IDE Governance via Atlassian MCP & skill.md",
        target_duration_sec=40.0,
        segments=[
            "Finally, App Decision Report brings governance directly to developers before a pull request is ever merged.",
            "Through Forge's native rovo MCP server module and our open-source skill dot M-D specification, coding agents in VS Code, Cursor, Claude Code, or Antigravity can invoke run decision audit, check claim contradictions, and human-approved remediation tools right from the IDE.",
            "Zero synthetic fallbacks. Zero external data leakage. One hundred percent evidence-backed confidence.",
            "App Decision Report — build with context, and ship with confidence.",
        ],
    ),
]


def probe_duration_seconds(audio_path: Path) -> float:
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(audio_path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return float(result.stdout.strip())


def create_silence_mp3(silence_path: Path, duration_sec: float) -> None:
    safe_duration = max(0.15, round(duration_sec, 3))
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=24000:cl=mono",
            "-t",
            f"{safe_duration:.3f}",
            "-q:a",
            "4",
            str(silence_path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )


def format_srt_timestamp(seconds: float) -> str:
    total_ms = int(round(max(0.0, seconds) * 1000))
    hours = total_ms // 3_600_000
    rem = total_ms % 3_600_000
    minutes = rem // 60_000
    rem = rem % 60_000
    secs = rem // 1000
    millis = rem % 1000
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"


async def synthesize_segment(text: str, out_path: Path) -> float:
    communicator = edge_tts.Communicate(
        text=text,
        voice=VOICE_NAME,
        rate=VOICE_RATE,
        pitch=VOICE_PITCH,
    )
    await communicator.save(str(out_path))
    return probe_duration_seconds(out_path)


async def build_voiceover_pipeline() -> None:
    if CHUNKS_DIR.exists():
        shutil.rmtree(CHUNKS_DIR)
    CHUNKS_DIR.mkdir(parents=True, exist_ok=True)

    concat_entries: List[Path] = []
    srt_blocks: List[str] = []
    scene_timings_output = []

    timeline_cursor_sec = 0.0
    srt_index = 1
    inter_segment_pause_sec = 0.35

    inter_pause_file = CHUNKS_DIR / "pause_inter.mp3"
    create_silence_mp3(inter_pause_file, inter_segment_pause_sec)
    actual_inter_pause_sec = probe_duration_seconds(inter_pause_file)

    for scene_idx, scene in enumerate(SCENES, start=1):
        scene_start_sec = timeline_cursor_sec
        spoken_durations: List[float] = []
        segment_files: List[Path] = []

        for seg_idx, seg_text in enumerate(scene.segments, start=1):
            chunk_path = CHUNKS_DIR / f"s{scene_idx:02d}_p{seg_idx:02d}.mp3"
            dur = await synthesize_segment(seg_text, chunk_path)
            spoken_durations.append(dur)
            segment_files.append(chunk_path)

        for idx, (seg_text, seg_file, seg_dur) in enumerate(
            zip(scene.segments, segment_files, spoken_durations)
        ):
            seg_start = timeline_cursor_sec
            seg_end = seg_start + seg_dur
            srt_blocks.append(
                f"{srt_index}\n{format_srt_timestamp(seg_start)} --> {format_srt_timestamp(seg_end)}\n{seg_text}\n"
            )
            srt_index += 1

            concat_entries.append(seg_file)
            timeline_cursor_sec = seg_end

            if idx < len(scene.segments) - 1:
                concat_entries.append(inter_pause_file)
                timeline_cursor_sec += actual_inter_pause_sec

        elapsed_in_scene = timeline_cursor_sec - scene_start_sec
        remaining_pad = max(0.5, scene.target_duration_sec - elapsed_in_scene)
        tail_silence_path = CHUNKS_DIR / f"s{scene_idx:02d}_tail_pad.mp3"
        create_silence_mp3(tail_silence_path, remaining_pad)
        actual_tail_sec = probe_duration_seconds(tail_silence_path)

        concat_entries.append(tail_silence_path)
        timeline_cursor_sec += actual_tail_sec
        scene_end_sec = timeline_cursor_sec

        scene_timings_output.append(
            {
                "sceneNumber": scene_idx,
                "sceneId": scene.scene_id,
                "title": scene.title,
                "startMs": int(round(scene_start_sec * 1000)),
                "endMs": int(round(scene_end_sec * 1000)),
                "durationMs": int(round((scene_end_sec - scene_start_sec) * 1000)),
                "spokenDurationMs": int(round(sum(spoken_durations) * 1000)),
            }
        )

    concat_list_file = CHUNKS_DIR / "concat_list.txt"
    concat_lines = [f"file '{p.as_posix()}'" for p in concat_entries]
    concat_list_file.write_text("\n".join(concat_lines) + "\n", encoding="utf-8")

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list_file),
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            "-ar",
            "24000",
            str(OUTPUT_MP3),
        ],
        capture_output=True,
        text=True,
        check=True,
    )

    final_total_sec = probe_duration_seconds(OUTPUT_MP3)
    OUTPUT_SRT.write_text("\n".join(srt_blocks), encoding="utf-8")

    timings_payload = {
        "voice": VOICE_NAME,
        "rate": VOICE_RATE,
        "totalDurationMs": int(round(final_total_sec * 1000)),
        "totalDurationFormatted": f"{int(final_total_sec // 60)}m {final_total_sec % 60:.1f}s",
        "scenes": scene_timings_output,
    }
    OUTPUT_TIMINGS.write_text(json.dumps(timings_payload, indent=2) + "\n", encoding="utf-8")

    shutil.rmtree(CHUNKS_DIR, ignore_errors=True)
    print(f"[VOICEOVER] Generated: {OUTPUT_MP3} ({timings_payload['totalDurationFormatted']})")
    print(f"[CAPTIONS]  Generated: {OUTPUT_SRT} ({srt_index - 1} caption cues)")
    print(f"[TIMINGS]   Generated: {OUTPUT_TIMINGS}")


if __name__ == "__main__":
    asyncio.run(build_voiceover_pipeline())
