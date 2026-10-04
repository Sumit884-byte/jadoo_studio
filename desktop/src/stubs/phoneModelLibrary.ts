/** Marketplace / user library of device skins — build later. */

export type PhoneModelSource = "builtin_generic" | "user_import" | "marketplace";

export interface PhoneModelDescriptor {
  id: string;
  displayName: string;
  source: PhoneModelSource;
  meshPath?: string;
  screenAspect: number;
  trademarkNotice?: string;
}

export interface PhoneModelLibrary {
  listBuiltin(): Promise<PhoneModelDescriptor[]>;
  importUserModel(file: File): Promise<PhoneModelDescriptor>;
  /** Future: fetch licensed packs from marketplace CDN */
  listMarketplace(): Promise<PhoneModelDescriptor[]>;
}

export class StubPhoneModelLibrary implements PhoneModelLibrary {
  async listBuiltin(): Promise<PhoneModelDescriptor[]> {
    return [
      {
        id: "generic-phone-6_7",
        displayName: "Generic 6.7″",
        source: "builtin_generic",
        screenAspect: 19.5 / 9,
      },
      {
        id: "generic-phone-6_1",
        displayName: "Generic 6.1″",
        source: "builtin_generic",
        screenAspect: 19.5 / 9,
      },
    ];
  }

  async importUserModel(_file: File): Promise<PhoneModelDescriptor> {
    throw new Error("User model import not implemented yet");
  }

  async listMarketplace(): Promise<PhoneModelDescriptor[]> {
    return [];
  }
}
