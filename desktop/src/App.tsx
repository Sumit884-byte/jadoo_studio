import { useState } from "react";
import { MotionConfig } from "motion/react";
import "./App.css";
import { loadSettings, saveSettings, type AppSettings } from "./core/settings";
import { OnboardingFlow } from "./features/onboarding/OnboardingFlow";
import { StudioShell } from "./features/studio/StudioShell";

function App() {
  // Honour the system "reduce motion" setting for every animated component.
  return (
    <MotionConfig reducedMotion="user">
      <Screens />
    </MotionConfig>
  );
}

function Screens() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  if (!settings.onboardingComplete) {
    return (
      <OnboardingFlow
        settings={settings}
        onComplete={(patch) => {
          const next = { ...settings, ...patch };
          saveSettings(next);
          setSettings(next);
        }}
      />
    );
  }

  return (
    <StudioShell
      settings={settings}
      onSettingsChange={setSettings}
      onResetOnboarding={() => {
        const next = {
          ...settings,
          onboardingComplete: false,
          handCalibrationDone: false,
          handProfile: null,
        };
        saveSettings(next);
        setSettings(next);
      }}
    />
  );
}

export default App;
