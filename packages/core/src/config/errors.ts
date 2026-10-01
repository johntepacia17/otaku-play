export class AppError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ScrapeError extends AppError {}
export class AgentError extends AppError {}
export class RenderError extends AppError {}
export class PublishError extends AppError {
  constructor(
    message: string,
    /** True when retrying the same request cannot succeed (e.g. expired token). */
    readonly fatal = false,
    cause?: unknown,
  ) {
    super(message, cause);
  }
}
