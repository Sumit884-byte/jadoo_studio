import { TriangleAlert } from "lucide-react";
import type { UserFacingError } from "../core/errors";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";

interface Props {
  error: UserFacingError;
  onRetry?: () => void;
}

export function ErrorBanner({ error, onRetry }: Props) {
  return (
    <Alert className="border-destructive/50 bg-destructive/10">
      <TriangleAlert className="text-danger" />
      <AlertTitle className="text-danger">{error.title}</AlertTitle>
      <AlertDescription>
        <p className="text-foreground">{error.message}</p>
        {error.recovery ? <p>{error.recovery}</p> : null}
        {onRetry ? (
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
            Try again
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
