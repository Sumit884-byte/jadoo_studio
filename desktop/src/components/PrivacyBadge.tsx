import { CloudUpload, ShieldCheck } from "lucide-react";
import { Badge } from "./ui/badge";

/** Says where frames go. A remote Vision crop URL must never look like the on-device state. */
export function PrivacyBadge({ remote }: { remote: boolean }) {
  return remote ? (
    <Badge variant="outline" className="border-danger/50 text-danger">
      <CloudUpload aria-hidden />
      Remote vision crop
    </Badge>
  ) : (
    <Badge variant="outline" className="text-muted-foreground">
      <ShieldCheck className="text-ok" aria-hidden />
      Offline · on-device
    </Badge>
  );
}
