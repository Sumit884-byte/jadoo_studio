/** Free vs paid tier — watermark and export limits. */

export type LicenseTier = "free" | "paid";

export interface LicenseCapabilities {
  tier: LicenseTier;
  maxExportHeight: number;
  watermarkEnabled: boolean;
  highQualityRender: boolean;
}

export interface LicenseService {
  getCapabilities(): Promise<LicenseCapabilities>;
  /** Future: online activation */
  activate(_licenseKey: string): Promise<void>;
}

const FREE: LicenseCapabilities = {
  tier: "free",
  maxExportHeight: 1080,
  watermarkEnabled: true,
  highQualityRender: false,
};

const PAID: LicenseCapabilities = {
  tier: "paid",
  maxExportHeight: 2160,
  watermarkEnabled: false,
  highQualityRender: true,
};

export class StubLicenseService implements LicenseService {
  constructor(private tier: LicenseTier = "free") {}

  async getCapabilities(): Promise<LicenseCapabilities> {
    return this.tier === "paid" ? PAID : FREE;
  }

  async activate(_licenseKey: string): Promise<void> {
    throw new Error("License activation not implemented yet");
  }
}
