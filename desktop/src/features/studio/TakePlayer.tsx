import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { formatDuration } from "../../recording/takeTypes";

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  src: string;
  /** Recorder clock. MediaRecorder WebM often reports an Infinity duration. */
  durationMs: number;
  playheadMs: number;
}

/** Playback bar for a take. Native controls would be mirrored along with the video. */
export function TakePlayer({ videoRef, src, durationMs, playheadMs }: Props) {
  const [playing, setPlaying] = useState(false);
  const [mediaMs, setMediaMs] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const sync = () => {
      setPlaying(!video.paused && !video.ended);
      setMediaMs(Number.isFinite(video.duration) ? video.duration * 1000 : 0);
    };
    sync();
    const events = ["play", "pause", "ended", "durationchange"] as const;
    for (const name of events) video.addEventListener(name, sync);
    return () => {
      for (const name of events) video.removeEventListener(name, sync);
    };
  }, [videoRef, src]);

  const total = Math.max(1, mediaMs || durationMs);
  const at = Math.min(playheadMs, total);

  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused && !video.ended) {
      video.pause();
      return;
    }
    // A new play() can be interrupted by a pause or a source change; that is not an error.
    void video.play().catch(() => undefined);
  };

  return (
    <div className="stage-preview flex shrink-0 items-center gap-3">
      <Button variant="secondary" size="icon-sm" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
        {playing ? <Pause /> : <Play />}
      </Button>
      <Slider
        aria-label="Playhead"
        min={0}
        max={total}
        step={10}
        value={[at]}
        onValueChange={([ms]) => {
          const video = videoRef.current;
          if (video) video.currentTime = ms / 1000;
        }}
      />
      <span className="shrink-0 font-mono text-xs text-muted-foreground">
        {formatDuration(at)} / {formatDuration(total)}
      </span>
    </div>
  );
}
