import { StageModel } from "./stage-model";

const stageModel = new StageModel(document.querySelector<HTMLCanvasElement>("#view3d")!);
const modelFile = document.querySelector<HTMLInputElement>("#model-file")!;
const modelStatus = document.querySelector<HTMLElement>("#model-status")!;

document.querySelector<HTMLButtonElement>("#upload-model")!.addEventListener("click", () => {
  modelFile.click();
});

modelFile.addEventListener("change", () => {
  const file = modelFile.files?.[0];
  modelFile.value = "";
  if (!file) return;
  modelStatus.hidden = false;
  modelStatus.textContent = `Reading ${file.name}`;
  void stageModel.load(file).then(
    (message) => {
      modelStatus.textContent = message;
    },
    (error: unknown) => {
      modelStatus.textContent = error instanceof Error ? error.message : "Could not read that model.";
    },
  );
});

window.addEventListener("resize", () => stageModel.resize());
