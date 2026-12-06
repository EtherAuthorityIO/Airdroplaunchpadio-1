export const FOUNDATION_SCHEMA_VERSION = 13;

export function assertDevelopmentInstallation(
  installation: { environment: string; schema_version: number } | undefined,
): void {
  if (installation && (
    installation.environment !== "development"
    || installation.schema_version < 1
    || installation.schema_version > FOUNDATION_SCHEMA_VERSION
  )) {
    throw new Error("Database installation identity does not match this development environment.");
  }
}
