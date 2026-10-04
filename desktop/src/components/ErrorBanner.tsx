import type { UserFacingError } from "../core/errors";

interface Props {
  error: UserFacingError;
  onRetry?: () => void;
}

export function ErrorBanner({ error, onRetry }: Props) {
  return (
    <div className="error-banner" role="alert">
      <div>
        <strong>{error.title}</strong>
        <p>{error.message}</p>
        {error.recovery ? <p className="muted">{error.recovery}</p> : null}
      </div>
      {onRetry ? (
        <button type="button" className="secondary" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}
