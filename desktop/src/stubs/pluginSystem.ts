/** Custom screen-content sources (video, live window, game capture) — build later. */

export interface ScreenContentFrame {
  timestampMs: number;
  width: number;
  height: number;
  /** RGBA or platform handle; compositor defines concrete type later */
  payload: ImageBitmap | null;
}

export interface ScreenContentPlugin {
  id: string;
  label: string;
  init(): Promise<void>;
  nextFrame(): Promise<ScreenContentFrame | null>;
  dispose(): Promise<void>;
}

export interface PluginHost {
  register(plugin: ScreenContentPlugin): void;
  list(): ScreenContentPlugin[];
  active(): ScreenContentPlugin | null;
  setActive(id: string | null): void;
}

export class StubPluginHost implements PluginHost {
  private plugins = new Map<string, ScreenContentPlugin>();
  private activeId: string | null = null;

  register(plugin: ScreenContentPlugin): void {
    this.plugins.set(plugin.id, plugin);
  }

  list(): ScreenContentPlugin[] {
    return [...this.plugins.values()];
  }

  active(): ScreenContentPlugin | null {
    return this.activeId ? this.plugins.get(this.activeId) ?? null : null;
  }

  setActive(id: string | null): void {
    if (id && !this.plugins.has(id)) throw new Error(`Unknown plugin: ${id}`);
    this.activeId = id;
  }
}
