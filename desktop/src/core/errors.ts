export type UserErrorCode =
  | "hand_not_visible"
  | "camera_in_use"
  | "camera_permission_denied"
  | "camera_not_found"
  | "camera_needs_https"
  | "recording_disk_full"
  | "export_failed"
  | "tracking_lost";

export interface UserFacingError {
  code: UserErrorCode;
  title: string;
  message: string;
  recovery?: string;
}

const ERROR_CATALOG: Record<UserErrorCode, Omit<UserFacingError, "code">> = {
  hand_not_visible: {
    title: "Hand not visible",
    message: "We can't see your hand clearly in the frame.",
    recovery: "Move closer, improve lighting, or raise your palm toward the camera.",
  },
  camera_in_use: {
    title: "Camera in use",
    message: "Another app is using the camera.",
    recovery: "Close other apps (Zoom, Teams, browser tabs) and try again.",
  },
  camera_permission_denied: {
    title: "Camera permission needed",
    message: "Conjure needs camera access to track your hand.",
    recovery: "Allow camera access in system settings, then restart the app.",
  },
  camera_not_found: {
    title: "No camera found",
    message: "We couldn't detect a webcam.",
    recovery: "Connect a camera or choose a different device in Settings.",
  },
  camera_needs_https: {
    title: "This page can't use the camera",
    message: "Browsers only allow the camera on https:// pages or on the computer itself.",
    recovery: "Open Conjure at http://127.0.0.1:8787 on this computer, or serve it over https.",
  },
  recording_disk_full: {
    title: "Not enough disk space",
    message: "Recording paused because the drive is full.",
    recovery: "Free space or choose another folder in Settings → Storage.",
  },
  export_failed: {
    title: "Export failed",
    message: "Something went wrong while writing the file.",
    recovery: "Try a different format or path. Partial files may be in your recovery folder.",
  },
  tracking_lost: {
    title: "Tracking lost",
    message: "The phone anchor drifted after fast motion or occlusion.",
    recovery: "Hold the pose steady for a moment or redo hand calibration.",
  },
};

export function userError(code: UserErrorCode): UserFacingError {
  return { code, ...ERROR_CATALOG[code] };
}

export function userErrorFromUnknown(err: unknown): UserFacingError {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError") return userError("camera_permission_denied");
    if (err.name === "NotFoundError") return userError("camera_not_found");
    if (err.name === "NotReadableError") return userError("camera_in_use");
  }
  return {
    code: "export_failed",
    title: "Something went wrong",
    message: err instanceof Error ? err.message : String(err),
  };
}
